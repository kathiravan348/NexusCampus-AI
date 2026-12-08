import { PolicyAcknowledgementSchema, PolicyVersionSchema } from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import {
  GOVERNANCE_BODY as B,
  LEARNER,
  PERSON,
  POLICY_ACKNOWLEDGEMENT_CLIENT as ACK_CLIENT,
  POLICY_VERSION as PV,
  ROLE_PROFILES,
  TENANT,
  USER,
} from "../fixtures";
import { server } from "../node";

const { riverside: rv, northbridge: nb } = TENANT;
const BASE = "http://localhost/api/v1";
const profileId = (tenantId: string, personId: string, kind: "staff" | "guardian") =>
  ROLE_PROFILES.find((p) => p.tenantId === tenantId && p.personId === personId && p.kind === kind)!
    .id;

let seq = 0;
const nextKey = () => `k-m90-pol-${++seq}`;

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

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  server.resetHandlers();
  resetMockDb();
});
afterAll(() => server.close());

describe("M90 policy write handlers", () => {
  it("approves draft versions, supersedes previous approved and blocks re-approval", async () => {
    const badDates = await post(
      `/policy-versions/${PV.nbAcadV2}/approve`,
      { effectiveFrom: "2026-12-01", nextReviewOn: "2026-12-01", approvingBodyId: B.nbSenate },
      { userId: USER.nbRobert, tenantId: nb },
    );
    expect(badDates.status).toBe(422);
    expect((await badDates.json()).error.details[0]?.path).toBe("nextReviewOn");

    const approve1 = await post(
      `/policy-versions/${PV.nbAcadV2}/approve`,
      { effectiveFrom: "2027-01-10", nextReviewOn: "2027-07-10", approvingBodyId: B.nbSenate },
      { userId: USER.nbRobert, tenantId: nb, key: "idemp-pol-app-1" },
    );
    expect(approve1.status).toBe(200);
    const approved = PolicyVersionSchema.parse(await approve1.json());
    expect(approved).toMatchObject({
      id: PV.nbAcadV2,
      status: "approved",
      approvedByStaffProfileId: profileId(nb, PERSON.nbRobert, "staff"),
      approvingBodyId: B.nbSenate,
      effectiveFrom: "2027-01-10",
      nextReviewOn: "2027-07-10",
    });
    expect(approved.approvedAt).not.toBeNull();

    // Previous approved version is superseded in the same change
    const prev = mockDb.policyVersions.find((v) => v.id === PV.nbAcadV1)!;
    expect(PolicyVersionSchema.parse(prev).status).toBe("superseded");

    // Replay returns 200; approving again with new key -> 409
    const replay = await post(
      `/policy-versions/${PV.nbAcadV2}/approve`,
      { effectiveFrom: "2027-01-10", nextReviewOn: "2027-07-10", approvingBodyId: B.nbSenate },
      { userId: USER.nbRobert, tenantId: nb, key: "idemp-pol-app-1" },
    );
    expect(replay.status).toBe(200);
    expect((await replay.json()).approvedAt).toBe(approved.approvedAt);
    expect(
      (
        await post(
          `/policy-versions/${PV.nbAcadV2}/approve`,
          { effectiveFrom: "2027-01-10", nextReviewOn: null, approvingBodyId: null },
          { userId: USER.nbRobert, tenantId: nb },
        )
      ).status,
    ).toBe(409);

    // Approving with nextReviewOn: null computes review date from policy.reviewEveryMonths (6)
    const finApprove = await post(`/policy-versions/${PV.rvFinV1}/approve`, {
      effectiveFrom: "2026-12-15",
      nextReviewOn: null,
      approvingBodyId: null,
    });
    expect(finApprove.status).toBe(200);
    expect(PolicyVersionSchema.parse(await finApprove.json())).toMatchObject({
      id: PV.rvFinV1,
      status: "approved",
      effectiveFrom: "2026-12-15",
      nextReviewOn: "2027-06-15",
      approvingBodyId: null,
    });
  });

  it("records self acknowledgements, clientId replay/conflict and audience guards", async () => {
    const clientA = "11111111-1111-4111-8111-111111111111";
    const ack1 = await post(
      "/policy-acknowledgements",
      { clientId: clientA, policyVersionId: PV.rvSafeV2 },
      { key: "idemp-ack-1" },
    );
    expect(ack1.status).toBe(201);
    const stored = PolicyAcknowledgementSchema.parse(await ack1.json());
    expect(stored).toMatchObject({
      policyVersionId: PV.rvSafeV2,
      subject: { kind: "staff", id: profileId(rv, PERSON.rvHelen, "staff") },
      clientId: clientA,
    });

    // Same Idempotency-Key -> 201 replay; new key + same clientId -> 200; another clientId -> 409
    const ackReplay = await post(
      "/policy-acknowledgements",
      { clientId: clientA, policyVersionId: PV.rvSafeV2 },
      { key: "idemp-ack-1" },
    );
    expect(ackReplay.status).toBe(201);
    expect((await ackReplay.json()).id).toBe(stored.id);

    const ackSameClient = await post("/policy-acknowledgements", {
      clientId: clientA,
      policyVersionId: PV.rvSafeV2,
    });
    expect(ackSameClient.status).toBe(200);
    expect(PolicyAcknowledgementSchema.parse(await ackSameClient.json()).id).toBe(stored.id);

    const ackSecondClient = await post("/policy-acknowledgements", {
      clientId: "22222222-2222-4222-8222-222222222222",
      policyVersionId: PV.rvSafeV2,
    });
    expect(ackSecondClient.status).toBe(409);

    // Existing fixture acknowledgement replays 200 with its clientId
    const tomReplay = await post(
      "/policy-acknowledgements",
      { clientId: ACK_CLIENT.rvStaffTom, policyVersionId: PV.rvSafeV2 },
      { userId: USER.rvTom },
    );
    expect(tomReplay.status).toBe(200);

    // Learner acknowledges a newly approved learner-audience policy for themselves
    await post(
      `/policy-versions/${PV.nbAcadV2}/approve`,
      { effectiveFrom: "2027-01-10", nextReviewOn: "2027-07-10", approvingBodyId: B.nbSenate },
      { userId: USER.nbRobert, tenantId: nb },
    );
    const jordanAck = await post(
      "/policy-acknowledgements",
      { clientId: "33333333-3333-4333-8333-333333333333", policyVersionId: PV.nbAcadV2 },
      { userId: USER.nbJordan, tenantId: nb },
    );
    expect(jordanAck.status).toBe(201);
    expect(PolicyAcknowledgementSchema.parse(await jordanAck.json()).subject).toEqual({
      kind: "learner",
      id: LEARNER.nbJordan,
    });

    // Learner outside audience -> 403
    const oliverDenied = await post(
      "/policy-acknowledgements",
      { clientId: "44444444-4444-4444-8444-444444444444", policyVersionId: PV.rvSafeV2 },
      { userId: USER.rvOliver },
    );
    expect(oliverDenied.status).toBe(403);

    // Version without acknowledgementRequired (approved rvFinV1) -> 409; draft / superseded -> 409
    expect(
      (
        await post("/policy-acknowledgements", {
          clientId: "55555555-5555-4555-8555-555555555555",
          policyVersionId: PV.rvFinV1,
        })
      ).status,
    ).toBe(409);
    await post(`/policy-versions/${PV.rvFinV1}/approve`, {
      effectiveFrom: "2026-12-15",
      nextReviewOn: null,
      approvingBodyId: null,
    });
    expect(
      (
        await post("/policy-acknowledgements", {
          clientId: "55555555-5555-4555-8555-555555555555",
          policyVersionId: PV.rvFinV1,
        })
      ).status,
    ).toBe(409);
    expect(
      (
        await post("/policy-acknowledgements", {
          clientId: "66666666-6666-4666-8666-666666666666",
          policyVersionId: PV.rvSafeV1,
        })
      ).status,
    ).toBe(409);

    // Extra fields (no acknowledging for someone else / no free text) -> 422, no echo
    const secretNote = "PrivateAckNote-661";
    const extraField = await post("/policy-acknowledgements", {
      clientId: "77777777-7777-4777-8777-777777777777",
      policyVersionId: PV.rvSafeV2,
      note: secretNote,
    });
    expect(extraField.status).toBe(422);
    expect(await extraField.text()).not.toContain(secretNote);
  });

  it("enforces permissions, staff profile, key, cross-tenant 404 and M90 plan", async () => {
    const approveBody = {
      effectiveFrom: "2026-12-20",
      nextReviewOn: "2027-06-20",
      approvingBodyId: B.rvBoard,
    };
    // Staff without policy.manage -> 403; guardian without policy.acknowledge -> 403
    expect(
      (await post(`/policy-versions/${PV.rvFinV1}/approve`, approveBody, { userId: USER.rvTom }))
        .status,
    ).toBe(403);
    expect(
      (
        await post(
          "/policy-acknowledgements",
          { clientId: "88888888-8888-4888-8888-888888888888", policyVersionId: PV.rvSafeV2 },
          { userId: USER.rvGrace },
        )
      ).status,
    ).toBe(403);

    // Cross-tenant / unknown ids -> 404
    const xTenant = await Promise.all([
      post(`/policy-versions/${PV.nbAcadV2}/approve`, {
        ...approveBody,
        approvingBodyId: null,
      }),
      post(`/policy-versions/${PV.rvFinV1}/approve`, {
        ...approveBody,
        approvingBodyId: B.nbSenate,
      }),
      post("/policy-acknowledgements", {
        clientId: "99999999-9999-4999-8999-999999999999",
        policyVersionId: PV.nbAcadV1,
      }),
      post("/policy-acknowledgements", {
        clientId: "99999999-9999-4999-8999-999999999999",
        policyVersionId: "plv-missing",
      }),
    ]);
    for (const res of xTenant) expect(res.status).toBe(404);

    expect(
      (
        await post(
          "/policy-acknowledgements",
          { clientId: "99999999-9999-4999-8999-999999999999", policyVersionId: PV.rvSafeV2 },
          { key: null },
        )
      ).status,
    ).toBe(400);

    // Missing active staff profile on approve -> 403
    mockDb.roleProfiles = mockDb.roleProfiles.filter(
      (p) => !(p.tenantId === rv && p.personId === PERSON.rvHelen && p.kind === "staff"),
    );
    expect((await post(`/policy-versions/${PV.rvFinV1}/approve`, approveBody)).status).toBe(403);

    resetMockDb();
    mockDb.entitlements = mockDb.entitlements.filter(
      (e) => !(e.tenantId === rv && e.moduleId === "M90"),
    );
    const disabledApprove = await post(`/policy-versions/${PV.rvFinV1}/approve`, approveBody);
    expect(disabledApprove.status).toBe(403);
    expect(await disabledApprove.json()).toMatchObject({ error: { code: "module_disabled" } });
    const disabledAck = await post("/policy-acknowledgements", {
      clientId: "99999999-9999-4999-8999-999999999999",
      policyVersionId: PV.rvSafeV2,
    });
    expect(disabledAck.status).toBe(403);
    expect(await disabledAck.json()).toMatchObject({ error: { code: "module_disabled" } });
  });
});
