import {
  CoverAssignmentSchema,
  CoverProposalSchema,
  type CoverManualAssignInput,
} from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import { COVER_IDS, PERSON, ROLE_PROFILES, TENANT, USER } from "../fixtures";
import { server } from "../node";

const nb = TENANT.northbridge;
const rv = TENANT.riverside;
const nbIds = COVER_IDS[nb];
const rvIds = COVER_IDS[rv];

const staffId = (personId: string) =>
  ROLE_PROFILES.find((p) => p.personId === personId && p.kind === "staff")!.id;

const nbRobertProfile = staffId(PERSON.nbRobert);
const nbElenaProfile = staffId(PERSON.nbElena);
const nbMarcusProfile = staffId(PERSON.nbMarcus);
const rvTomProfile = staffId(PERSON.rvTom);

const openSlot = () =>
  mockDb.coverRequests.find((r) => r.id === nbIds.reqOpen)!.periods[0]!.timetableSlotId;
const coveredSlot = () =>
  mockDb.coverRequests.find((r) => r.id === nbIds.reqCovered)!.periods[0]!.timetableSlotId;

function send(
  path: string,
  body?: unknown,
  options: { user?: string; tenant?: string; key?: string | null; method?: "POST" | "GET" } = {},
) {
  const {
    user = USER.nbRobert,
    tenant = nb,
    key = globalThis.crypto.randomUUID(),
    method = "POST",
  } = options;
  const headers: Record<string, string> = {
    [MOCK_HEADER.tenant]: tenant,
    [MOCK_HEADER.user]: user,
    ...(body === undefined ? {} : { "Content-Type": "application/json" }),
  };
  if (method === "POST" && key !== null) headers["Idempotency-Key"] = key;
  return fetch(`http://localhost/api/v1${path}`, {
    method,
    headers,
    body: body === undefined ? null : JSON.stringify(body),
  });
}

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  vi.useRealTimers();
  server.resetHandlers();
  resetMockDb();
});
afterAll(() => server.close());

describe("M51 writes — AI proposals accept and override", () => {
  it("never assigns on read; accept creates one proposal assignment and updates status", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-08T09:00:00Z"));
    const prop = mockDb.coverProposals.find((p) => p.id === nbIds.propPending)!;
    const altPropId = "cover-prop-nb-alt";
    mockDb.coverProposals.push({
      ...prop,
      id: altPropId,
      rank: 2,
      proposedStaffProfileId: nbRobertProfile,
    });

    const listRes = await send(`/cover-proposals?coverRequestId=${nbIds.reqOpen}`, undefined, {
      method: "GET",
    });
    expect(listRes.status).toBe(200);
    expect(mockDb.coverAssignments.filter((a) => a.coverRequestId === nbIds.reqOpen)).toHaveLength(
      0,
    );

    const key = globalThis.crypto.randomUUID();
    const res = await send(`/cover-proposals/${nbIds.propPending}/accept`, undefined, { key });
    expect(res.status).toBe(200);
    const decided = CoverProposalSchema.parse(await res.json());
    expect(decided).toMatchObject({
      decision: "accepted",
      chosenStaffProfileId: null,
      decidedByStaffProfileId: nbRobertProfile,
      decidedAt: "2026-12-08T09:00:00.000Z",
    });

    const created = mockDb.coverAssignments.filter((a) => a.coverRequestId === nbIds.reqOpen);
    expect(created).toHaveLength(1);
    expect(created[0]).toMatchObject({
      source: "proposal",
      coverProposalId: nbIds.propPending,
      coverStaffProfileId: nbMarcusProfile,
      assignedByStaffProfileId: nbRobertProfile,
      status: "assigned",
      notifiedAt: null,
    });
    expect(mockDb.coverRequests.find((r) => r.id === nbIds.reqOpen)?.status).toBe("covered");
    expect(mockDb.coverProposals.find((p) => p.id === altPropId)?.decision).toBe("pending");

    const replay = await send(`/cover-proposals/${nbIds.propPending}/accept`, undefined, { key });
    expect(replay.status).toBe(200);
    expect(await replay.json()).toEqual(decided);
    expect(mockDb.coverAssignments.filter((a) => a.coverRequestId === nbIds.reqOpen)).toHaveLength(
      1,
    );
    expect((await send(`/cover-proposals/${nbIds.propPending}/accept`)).status).toBe(409);
    expect((await send(`/cover-proposals/${altPropId}/accept`)).status).toBe(409);
  });

  it("overrides a proposal with a manual assignment and rejects absent/foreign staff", async () => {
    const absent = await send(`/cover-proposals/${nbIds.propPending}/override`, {
      chosenStaffProfileId: nbElenaProfile,
    });
    expect(absent.status).toBe(422);
    expect(await absent.json()).toMatchObject({
      error: { details: [{ path: "chosenStaffProfileId" }] },
    });

    const foreign = await send(`/cover-proposals/${nbIds.propPending}/override`, {
      chosenStaffProfileId: rvTomProfile,
    });
    expect(foreign.status).toBe(422);

    const res = await send(`/cover-proposals/${nbIds.propPending}/override`, {
      chosenStaffProfileId: nbRobertProfile,
    });
    expect(res.status).toBe(200);
    expect(CoverProposalSchema.parse(await res.json())).toMatchObject({
      decision: "overridden",
      chosenStaffProfileId: nbRobertProfile,
      decidedByStaffProfileId: nbRobertProfile,
    });
    const created = mockDb.coverAssignments.filter((a) => a.coverRequestId === nbIds.reqOpen);
    expect(created).toHaveLength(1);
    expect(created[0]).toMatchObject({
      source: "manual",
      coverProposalId: null,
      coverStaffProfileId: nbRobertProfile,
      status: "assigned",
    });
    expect(mockDb.coverRequests.find((r) => r.id === nbIds.reqOpen)?.status).toBe("covered");
    expect(
      (
        await send(`/cover-proposals/${nbIds.propPending}/override`, {
          chosenStaffProfileId: nbMarcusProfile,
        })
      ).status,
    ).toBe(409);
  });
});

describe("M51 writes — manual assign, notify, cancel, done and status flow", () => {
  it("validates manual assign, notifies once, cancels and tracks multi-period status", async () => {
    const base: CoverManualAssignInput = {
      coverRequestId: nbIds.reqOpen,
      timetableSlotId: openSlot(),
      coverStaffProfileId: nbMarcusProfile,
    };
    const badSlot = await send("/cover-assignments", { ...base, timetableSlotId: coveredSlot() });
    expect(badSlot.status).toBe(422);
    expect(await badSlot.json()).toMatchObject({
      error: { details: [{ path: "timetableSlotId" }] },
    });
    expect(
      (await send("/cover-assignments", { ...base, coverStaffProfileId: nbElenaProfile })).status,
    ).toBe(422);
    expect(
      (await send("/cover-assignments", { ...base, coverStaffProfileId: rvTomProfile })).status,
    ).toBe(422);

    const createKey = globalThis.crypto.randomUUID();
    const res = await send("/cover-assignments", base, { key: createKey });
    expect(res.status).toBe(201);
    const created = CoverAssignmentSchema.parse(await res.json());
    expect(created).toMatchObject({ source: "manual", coverProposalId: null, notifiedAt: null });
    expect(mockDb.coverRequests.find((r) => r.id === nbIds.reqOpen)?.status).toBe("covered");

    const replay = await send("/cover-assignments", base, { key: createKey });
    expect(replay.status).toBe(201);
    expect(await replay.json()).toEqual(created);
    expect((await send("/cover-assignments", base)).status).toBe(409);

    const notifyRes = await send(`/cover-assignments/${created.id}/notify`);
    expect(notifyRes.status).toBe(200);
    expect(CoverAssignmentSchema.parse(await notifyRes.json()).notifiedAt).not.toBeNull();
    expect((await send(`/cover-assignments/${created.id}/notify`)).status).toBe(409);

    const cancelRes = await send(`/cover-assignments/${created.id}/cancel`);
    expect(cancelRes.status).toBe(200);
    expect(CoverAssignmentSchema.parse(await cancelRes.json()).status).toBe("cancelled");
    expect(mockDb.coverRequests.find((r) => r.id === nbIds.reqOpen)?.status).toBe("open");
    expect((await send(`/cover-assignments/${created.id}/cancel`)).status).toBe(409);
    expect((await send("/cover-assignments", base)).status).toBe(201);

    const cancelledReq = mockDb.coverRequests.find((r) => r.id === nbIds.reqCancelled)!;
    expect(
      (
        await send("/cover-assignments", {
          coverRequestId: nbIds.reqCancelled,
          timetableSlotId: cancelledReq.periods[0]!.timetableSlotId,
          coverStaffProfileId: nbElenaProfile,
        })
      ).status,
    ).toBe(409);

    const reqOpen = mockDb.coverRequests.find((r) => r.id === nbIds.reqOpen)!;
    const reqCovered = mockDb.coverRequests.find((r) => r.id === nbIds.reqCovered)!;
    const twoPeriodId = "cover-req-nb-two-periods";
    mockDb.coverRequests.push({
      ...reqOpen,
      id: twoPeriodId,
      periods: [reqOpen.periods[0]!, reqCovered.periods[0]!],
      status: "open",
    });
    const p1 = CoverAssignmentSchema.parse(
      await (
        await send("/cover-assignments", {
          coverRequestId: twoPeriodId,
          timetableSlotId: reqOpen.periods[0]!.timetableSlotId,
          coverStaffProfileId: nbMarcusProfile,
        })
      ).json(),
    );
    expect(mockDb.coverRequests.find((r) => r.id === twoPeriodId)?.status).toBe("partly_covered");
    await send("/cover-assignments", {
      coverRequestId: twoPeriodId,
      timetableSlotId: reqCovered.periods[0]!.timetableSlotId,
      coverStaffProfileId: nbRobertProfile,
    });
    expect(mockDb.coverRequests.find((r) => r.id === twoPeriodId)?.status).toBe("covered");
    expect((await send(`/cover-assignments/${p1.id}/cancel`)).status).toBe(200);
    expect(mockDb.coverRequests.find((r) => r.id === twoPeriodId)?.status).toBe("partly_covered");
  });

  it("lets only the cover teacher mark done (404 teacher, 403 manager, 200 replay)", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-08T10:00:00Z"));
    const created = CoverAssignmentSchema.parse(
      await (
        await send("/cover-assignments", {
          coverRequestId: nbIds.reqOpen,
          timetableSlotId: openSlot(),
          coverStaffProfileId: nbMarcusProfile,
        })
      ).json(),
    );

    expect(
      (await send(`/cover-assignments/${created.id}/done`, undefined, { user: USER.nbElena }))
        .status,
    ).toBe(404);
    expect(
      (await send(`/cover-assignments/${created.id}/done`, undefined, { user: USER.nbRobert }))
        .status,
    ).toBe(403);

    const doneRes = await send(`/cover-assignments/${created.id}/done`, undefined, {
      user: USER.nbMarcus,
    });
    expect(doneRes.status).toBe(200);
    const done = CoverAssignmentSchema.parse(await doneRes.json());
    expect(done).toMatchObject({ status: "done", updatedAt: "2026-12-08T10:00:00.000Z" });

    vi.setSystemTime(new Date("2026-12-08T11:00:00Z"));
    const repeat = await send(`/cover-assignments/${created.id}/done`, undefined, {
      user: USER.nbMarcus,
    });
    expect(repeat.status).toBe(200);
    expect(await repeat.json()).toEqual(done);
  });
});

describe("M51 writes — access, isolation, active profile, idempotency and entitlement", () => {
  it("enforces permissions, 404 isolation, active profile, key and M51 entitlement", async () => {
    const created = CoverAssignmentSchema.parse(
      await (
        await send("/cover-assignments", {
          coverRequestId: nbIds.reqOpen,
          timetableSlotId: openSlot(),
          coverStaffProfileId: nbMarcusProfile,
        })
      ).json(),
    );
    const manualBody: CoverManualAssignInput = {
      coverRequestId: nbIds.reqOpen,
      timetableSlotId: openSlot(),
      coverStaffProfileId: nbMarcusProfile,
    };
    const manageRoutes = [
      [`/cover-proposals/${nbIds.propPending}/accept`, undefined],
      [`/cover-proposals/${nbIds.propPending}/override`, { chosenStaffProfileId: nbRobertProfile }],
      ["/cover-assignments", manualBody],
      [`/cover-assignments/${created.id}/notify`, undefined],
      [`/cover-assignments/${created.id}/cancel`, undefined],
    ] as const;

    for (const [path, body] of manageRoutes) {
      expect((await send(path, body, { key: null })).status).toBe(400);
      expect((await send(path, body, { user: USER.nbElena })).status).toBe(403);
      for (const denied of [USER.nbPatricia, USER.nbJordan]) {
        const res = await send(path, body, { user: denied });
        expect(res.status).toBe(403);
        expect(await res.json()).toMatchObject({ error: { code: "forbidden" } });
      }
    }
    expect(
      (
        await send(`/cover-assignments/${created.id}/done`, undefined, {
          user: USER.nbMarcus,
          key: null,
        })
      ).status,
    ).toBe(400);
    for (const denied of [USER.nbPatricia, USER.nbJordan]) {
      expect(
        (await send(`/cover-assignments/${created.id}/done`, undefined, { user: denied })).status,
      ).toBe(403);
    }

    const overrideBody = { chosenStaffProfileId: nbRobertProfile };
    for (const [path, body, user] of [
      [`/cover-proposals/${rvIds.propPending}/accept`, undefined, USER.nbRobert],
      [`/cover-proposals/${rvIds.propPending}/override`, overrideBody, USER.nbRobert],
      [
        "/cover-assignments",
        { ...manualBody, coverRequestId: rvIds.reqPartlyCovered },
        USER.nbRobert,
      ],
      [`/cover-assignments/${rvIds.assignAssigned}/notify`, undefined, USER.nbRobert],
      [`/cover-assignments/${rvIds.assignAssigned}/cancel`, undefined, USER.nbRobert],
      [`/cover-assignments/${rvIds.assignAssigned}/done`, undefined, USER.nbMarcus],
    ] as const) {
      const res = await send(path, body, { user });
      expect(res.status).toBe(404);
      expect(await res.text()).not.toMatch(/Amira|Tom|Helen|Science|English/i);
    }

    const robertRole = mockDb.roleProfiles.find((r) => r.id === nbRobertProfile)!;
    const robertIdx = mockDb.roleProfiles.indexOf(robertRole);
    mockDb.roleProfiles[robertIdx] = { ...robertRole, status: "inactive" };
    expect((await send(`/cover-assignments/${created.id}/notify`)).status).toBe(403);
    mockDb.roleProfiles[robertIdx] = robertRole;

    mockDb.entitlements = mockDb.entitlements.filter(
      (row) => !(row.tenantId === nb && row.moduleId === "M51"),
    );
    for (const [path, body] of manageRoutes) {
      const res = await send(path, body, { user: USER.nbRobert });
      expect(res.status).toBe(403);
      expect(await res.json()).toMatchObject({ error: { code: "module_disabled" } });
    }
    const doneDisabled = await send(`/cover-assignments/${created.id}/done`, undefined, {
      user: USER.nbMarcus,
    });
    expect(doneDisabled.status).toBe(403);
    expect(await doneDisabled.json()).toMatchObject({ error: { code: "module_disabled" } });
  });
});
