import {
  GovernanceMeetingSchema,
  GovernanceMinutesAiSummarySchema,
  GovernanceMinutesSchema,
  GovernanceResolutionSchema,
} from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import {
  GOVERNANCE_BODY as B,
  GOVERNANCE_MEETING as M,
  GOVERNANCE_MINUTES_AI_SUMMARY as SUM,
  GOVERNANCE_MINUTES_ID as MIN,
  PERSON,
  ROLE_PROFILES,
  TENANT,
  USER,
} from "../fixtures";
import { server } from "../node";

const { riverside: rv, northbridge: nb } = TENANT;
const BASE = "http://localhost/api/v1";
const staffId = (tenantId: string, personId: string) =>
  ROLE_PROFILES.find(
    (p) => p.tenantId === tenantId && p.personId === personId && p.kind === "staff",
  )!.id;

let seq = 0;
const nextKey = () => `k-m90-gov-${++seq}`;

function post(
  path: string,
  body?: unknown,
  opts: { userId?: string; tenantId?: string; key?: string | null } = {},
) {
  const { userId = USER.rvHelen, tenantId = rv, key = nextKey() } = opts;
  const headers: Record<string, string> = {
    [MOCK_HEADER.tenant]: tenantId,
    [MOCK_HEADER.user]: userId,
  };
  if (key !== null) headers["Idempotency-Key"] = key;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  return fetch(`${BASE}${path}`, {
    method: "POST",
    headers,
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}

const meetingPayload = (overrides: Record<string, unknown> = {}) => ({
  clientId: "11111111-1111-4111-8111-111111111111",
  bodyId: B.rvBoard,
  title: "Extraordinary Finance Review",
  startsAt: "2026-10-01T09:00:00Z",
  endsAt: "2026-10-01T10:30:00Z",
  location: "Council Room",
  agenda: [
    {
      order: 1,
      title: "Review audit schedule",
      presenterStaffProfileId: staffId(rv, PERSON.rvHelen),
      paperFileIds: [],
    },
    { order: 2, title: "Approve reserve plan", presenterStaffProfileId: null, paperFileIds: [] },
  ],
  ...overrides,
});

const resolutionPayload = (meetingId: string, overrides: Record<string, unknown> = {}) => ({
  clientId: "22222222-2222-4222-8222-222222222222",
  meetingId,
  agendaOrder: 2,
  number: "RV-GB-2026/09",
  text: "Approve the updated capital reserve plan for spring term.",
  votesFor: 3,
  votesAgainst: 0,
  abstentions: 0,
  outcome: "passed",
  ...overrides,
});

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  server.resetHandlers();
  resetMockDb();
});
afterAll(() => server.close());

describe("M90 governance write handlers", () => {
  it("runs schedule -> hold -> resolution -> minutes approve, blocking repeats", async () => {
    const before = mockDb.governanceMeetings.length;
    const sched1 = await post("/governance-meetings", meetingPayload(), { key: "idemp-sched-1" });
    expect(sched1.status).toBe(201);
    const created = GovernanceMeetingSchema.parse(await sched1.json());
    expect(created).toMatchObject({
      bodyId: B.rvBoard,
      status: "scheduled",
      packFileId: null,
      cancelReason: null,
    });
    expect(mockDb.governanceMeetings).toHaveLength(before + 1);

    const schedReplay = await post("/governance-meetings", meetingPayload(), {
      key: "idemp-sched-1",
    });
    expect(schedReplay.status).toBe(201);
    expect(GovernanceMeetingSchema.parse(await schedReplay.json()).id).toBe(created.id);

    const schedDedupe = await post("/governance-meetings", meetingPayload());
    expect(schedDedupe.status).toBe(200);
    expect(GovernanceMeetingSchema.parse(await schedDedupe.json()).id).toBe(created.id);
    expect(mockDb.governanceMeetings).toHaveLength(before + 1);

    // Resolution before hold -> 409; future meeting hold -> 409
    expect((await post("/governance-resolutions", resolutionPayload(created.id))).status).toBe(409);
    expect((await post(`/governance-meetings/${M.rvSubScheduled}/hold`)).status).toBe(409);

    const hold1 = await post(`/governance-meetings/${created.id}/hold`, undefined, {
      key: "idemp-hold-1",
    });
    expect(hold1.status).toBe(200);
    const held = GovernanceMeetingSchema.parse(await hold1.json());
    expect(held.status).toBe("held");
    expect(
      (await post(`/governance-meetings/${created.id}/hold`, undefined, { key: "idemp-hold-1" }))
        .status,
    ).toBe(200);
    expect((await post(`/governance-meetings/${created.id}/hold`)).status).toBe(409);

    // Cancel a held meeting -> 409, no echo of reason
    const secretReason = "ConfidentialCancelReason-881";
    const cancelHeld = await post(`/governance-meetings/${created.id}/cancel`, {
      cancelReason: secretReason,
    });
    expect(cancelHeld.status).toBe(409);
    expect(await cancelHeld.text()).not.toContain(secretReason);

    // Record resolution -> 201, replay & clientId dedupe, duplicate number -> 409, bad agenda -> 422
    const res1 = await post("/governance-resolutions", resolutionPayload(created.id), {
      key: "idemp-res-1",
    });
    expect(res1.status).toBe(201);
    const rec = GovernanceResolutionSchema.parse(await res1.json());
    expect(rec.recordedByStaffProfileId).toBe(staffId(rv, PERSON.rvHelen));
    expect((await post("/governance-resolutions", resolutionPayload(created.id))).status).toBe(200);

    const secretText = "ConfidentialResolutionText-992";
    const dupNum = await post(
      "/governance-resolutions",
      resolutionPayload(created.id, {
        clientId: "33333333-3333-4333-8333-333333333333",
        text: secretText,
      }),
    );
    expect(dupNum.status).toBe(409);
    expect(await dupNum.text()).not.toContain(secretText);

    const badAgenda = await post(
      "/governance-resolutions",
      resolutionPayload(created.id, {
        clientId: "44444444-4444-4444-8444-444444444444",
        agendaOrder: 9,
        number: "RV-GB-2026/10",
        text: secretText,
      }),
    );
    expect(badAgenda.status).toBe(422);
    const badAgendaJson = await badAgenda.json();
    expect(badAgendaJson.error.details[0]?.path).toBe("agendaOrder");
    expect(JSON.stringify(badAgendaJson)).not.toContain(secretText);

    // Minutes approve: draft -> approved once, replay -> 200, second approve -> 409
    const min1 = await post(`/governance-minutes/${MIN.rvAutumnV2}/approve`, undefined, {
      key: "idemp-min-1",
    });
    expect(min1.status).toBe(200);
    const approved = GovernanceMinutesSchema.parse(await min1.json());
    expect(approved).toMatchObject({
      status: "approved",
      approvedByStaffProfileId: staffId(rv, PERSON.rvHelen),
    });
    expect(approved.approvedAt).not.toBeNull();
    expect(
      (
        await post(`/governance-minutes/${MIN.rvAutumnV2}/approve`, undefined, {
          key: "idemp-min-1",
        })
      ).status,
    ).toBe(200);
    expect((await post(`/governance-minutes/${MIN.rvAutumnV2}/approve`)).status).toBe(409);
    expect((await post(`/governance-minutes/${MIN.rvAutumnV1}/approve`)).status).toBe(409);
  });

  it("cancels scheduled meetings and decides AI summaries with no echo", async () => {
    const emptyCancel = await post(`/governance-meetings/${M.rvSubScheduled}/cancel`, {
      cancelReason: "   ",
    });
    expect(emptyCancel.status).toBe(422);
    expect((await emptyCancel.json()).error.details[0]?.path).toBe("cancelReason");

    const cancel1 = await post(
      `/governance-meetings/${M.rvSubScheduled}/cancel`,
      { cancelReason: "Deferred to summer term." },
      { key: "idemp-cancel-1" },
    );
    expect(cancel1.status).toBe(200);
    expect(GovernanceMeetingSchema.parse(await cancel1.json())).toMatchObject({
      status: "cancelled",
      cancelReason: "Deferred to summer term.",
    });
    expect(
      (
        await post(
          `/governance-meetings/${M.rvSubScheduled}/cancel`,
          { cancelReason: "Deferred to summer term." },
          { key: "idemp-cancel-1" },
        )
      ).status,
    ).toBe(200);
    expect(
      (
        await post(`/governance-meetings/${M.rvSubScheduled}/cancel`, {
          cancelReason: "Already cancelled.",
        })
      ).status,
    ).toBe(409);

    // AI summary: already decided -> 409; add a pending summary in Riverside for full decision checks
    expect(
      (
        await post(`/governance-minutes-ai-summaries/${SUM.rvAutumn}/decision`, {
          decision: "accepted",
          editedSummary: null,
        })
      ).status,
    ).toBe(409);

    const pendingA = {
      ...mockDb.governanceMinutesAiSummaries.find((s) => s.id === SUM.rvAutumn)!,
      id: "gmas-rv-pending-1",
      minutesId: MIN.rvAutumnV2,
      decision: "pending" as const,
      decidedByStaffProfileId: null,
      decidedAt: null,
    };
    const pendingB = { ...pendingA, id: "gmas-rv-pending-2" };
    mockDb.governanceMinutesAiSummaries.push(pendingA, pendingB);

    const noText = await post(`/governance-minutes-ai-summaries/${pendingA.id}/decision`, {
      decision: "edited",
      editedSummary: null,
    });
    expect(noText.status).toBe(422);
    expect((await noText.json()).error.details[0]?.path).toBe("editedSummary");

    const secretSummary = "PrivateAiEditedText-774";
    const strayText = await post(`/governance-minutes-ai-summaries/${pendingA.id}/decision`, {
      decision: "accepted",
      editedSummary: secretSummary,
    });
    expect(strayText.status).toBe(422);
    expect(await strayText.text()).not.toContain(secretSummary);

    const edited = await post(`/governance-minutes-ai-summaries/${pendingA.id}/decision`, {
      decision: "edited",
      editedSummary: "Chair-approved board summary.",
    });
    expect(edited.status).toBe(200);
    expect(GovernanceMinutesAiSummarySchema.parse(await edited.json())).toMatchObject({
      decision: "edited",
      summary: "Chair-approved board summary.",
      decidedByStaffProfileId: staffId(rv, PERSON.rvHelen),
    });
    expect(
      (
        await post(`/governance-minutes-ai-summaries/${pendingA.id}/decision`, {
          decision: "rejected",
          editedSummary: null,
        })
      ).status,
    ).toBe(409);

    const accepted = await post(
      `/governance-minutes-ai-summaries/${pendingB.id}/decision`,
      { decision: "accepted", editedSummary: null },
      { key: "idemp-ai-1" },
    );
    expect(accepted.status).toBe(200);
    expect(GovernanceMinutesAiSummarySchema.parse(await accepted.json())).toMatchObject({
      decision: "accepted",
      summary: pendingB.summary,
    });
    expect(
      (
        await post(
          `/governance-minutes-ai-summaries/${pendingB.id}/decision`,
          { decision: "accepted", editedSummary: null },
          { key: "idemp-ai-1" },
        )
      ).status,
    ).toBe(200);
    expect(
      (
        await post(`/governance-minutes-ai-summaries/${pendingB.id}/decision`, {
          decision: "rejected",
          editedSummary: null,
        })
      ).status,
    ).toBe(409);
  });

  it("enforces permissions, staff profile, key, cross-tenant 404 and M90 plan", async () => {
    const nonManagers = [
      { userId: USER.rvTom },
      { userId: USER.rvGrace },
      { userId: USER.rvOliver },
    ];
    for (const opts of nonManagers) {
      const checks = await Promise.all([
        post("/governance-meetings", meetingPayload(), opts),
        post(`/governance-meetings/${M.rvSubScheduled}/hold`, undefined, opts),
        post(`/governance-meetings/${M.rvSubScheduled}/cancel`, { cancelReason: "Moved" }, opts),
        post("/governance-resolutions", resolutionPayload(M.rvAutumnHeld), opts),
        post(`/governance-minutes/${MIN.rvAutumnV2}/approve`, undefined, opts),
        post(
          `/governance-minutes-ai-summaries/${SUM.rvAutumn}/decision`,
          { decision: "accepted", editedSummary: null },
          opts,
        ),
      ]);
      for (const res of checks) expect(res.status).toBe(403);
    }

    const xTenant = await Promise.all([
      post("/governance-meetings", meetingPayload({ bodyId: B.nbSenate })),
      post(
        "/governance-meetings",
        meetingPayload({
          agenda: [
            {
              order: 1,
              title: "Cross-tenant presenter",
              presenterStaffProfileId: staffId(nb, PERSON.nbRobert),
              paperFileIds: [],
            },
          ],
        }),
      ),
      post(`/governance-meetings/${M.nbFallHeld}/hold`),
      post(`/governance-meetings/${M.nbFallHeld}/cancel`, { cancelReason: "No" }),
      post("/governance-resolutions", resolutionPayload(M.nbFallHeld)),
      post(`/governance-minutes/${MIN.nbFallV1}/approve`),
      post(`/governance-minutes-ai-summaries/${SUM.nbFall}/decision`, {
        decision: "accepted",
        editedSummary: null,
      }),
    ]);
    for (const res of xTenant) expect(res.status).toBe(404);

    expect((await post("/governance-meetings", meetingPayload(), { key: null })).status).toBe(400);

    mockDb.roleProfiles = mockDb.roleProfiles.filter(
      (p) => !(p.tenantId === rv && p.personId === PERSON.rvHelen && p.kind === "staff"),
    );
    expect((await post("/governance-resolutions", resolutionPayload(M.rvAutumnHeld))).status).toBe(
      403,
    );
    expect((await post(`/governance-minutes/${MIN.rvAutumnV2}/approve`)).status).toBe(403);
    expect(
      (
        await post(`/governance-minutes-ai-summaries/${SUM.rvAutumn}/decision`, {
          decision: "accepted",
          editedSummary: null,
        })
      ).status,
    ).toBe(403);

    resetMockDb();
    mockDb.entitlements = mockDb.entitlements.filter(
      (e) => !(e.tenantId === rv && e.moduleId === "M90"),
    );
    const disabled = await post("/governance-meetings", meetingPayload());
    expect(disabled.status).toBe(403);
    expect(await disabled.json()).toMatchObject({ error: { code: "module_disabled" } });
  });
});
