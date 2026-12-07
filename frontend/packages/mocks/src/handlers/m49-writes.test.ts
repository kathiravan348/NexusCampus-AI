import {
  StaffClockEventSchema,
  StaffLeaveRequestSchema,
  type StaffClockEventInput,
  type StaffLeaveRequestInput,
} from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import { PERSON, ROLE_PROFILES, STAGE5_PAY_IDS, TENANT, USER } from "../fixtures";
import { server } from "../node";

const rv = TENANT.riverside;
const ls = TENANT.littleSteps;
const nb = TENANT.northbridge;
const hm = TENANT.harmony;
const rvLeaveType = STAGE5_PAY_IDS[rv].leaveType;
const rvLeaveId = STAGE5_PAY_IDS[rv].leaveRequest;
const lsLeaveId = STAGE5_PAY_IDS[ls].leaveRequest;
const nbLeaveId = STAGE5_PAY_IDS[nb].leaveRequest;
const hmLeaveId = STAGE5_PAY_IDS[hm].leaveRequest;

const staffId = (personId: string) =>
  ROLE_PROFILES.find((p) => p.personId === personId && p.kind === "staff")!.id;
const rvTomProfile = staffId(PERSON.rvTom);
const rvHelenProfile = staffId(PERSON.rvHelen);

function send(
  path: string,
  body?: unknown,
  options: { user?: string; tenant?: string; key?: string | null } = {},
) {
  const { user = USER.rvTom, tenant = rv, key = globalThis.crypto.randomUUID() } = options;
  const headers: Record<string, string> = {
    [MOCK_HEADER.tenant]: tenant,
    [MOCK_HEADER.user]: user,
    ...(body === undefined ? {} : { "Content-Type": "application/json" }),
  };
  if (key !== null) headers["Idempotency-Key"] = key;
  return fetch(`http://localhost/api/v1${path}`, {
    method: "POST",
    headers,
    body: body === undefined ? null : JSON.stringify(body),
  });
}

const tomBalance = () =>
  mockDb.leaveBalances.find(
    (b) => b.tenantId === rv && b.staffProfileId === rvTomProfile && b.year === 2026,
  )!;

const clockInput = (patch: Partial<StaffClockEventInput> = {}): StaffClockEventInput => ({
  clientId: globalThis.crypto.randomUUID(),
  kind: "in",
  at: "2026-12-08T08:00:00Z",
  method: "app",
  deviceId: null,
  ...patch,
});

const leaveInput = (patch: Partial<StaffLeaveRequestInput> = {}): StaffLeaveRequestInput => ({
  leaveTypeId: rvLeaveType,
  from: "2026-11-02",
  to: "2026-11-04",
  halfDay: "none",
  reason: "Family trip.",
  coverNeeded: true,
  ...patch,
});

const asHelen = { user: USER.rvHelen };
const approve = { decision: "approved", note: null };

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  vi.useRealTimers();
  server.resetHandlers();
  resetMockDb();
});
afterAll(() => server.close());

describe("M49 writes — staff clock events (L2 clientId dedupe)", () => {
  it("records clock-in (201), replays same clientId as 200 once, rejects future at", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-08T08:05:00Z"));
    const input = clockInput();
    mockDb.staffClockEvents.push({
      ...mockDb.staffClockEvents[0]!,
      id: "staff-clock-other-tenant",
      tenantId: nb,
      clientId: input.clientId,
    });

    const first = await send("/staff-clock-events", input);
    expect(first.status).toBe(201);
    const saved = StaffClockEventSchema.parse(await first.json());
    expect(saved).toMatchObject({
      ...input,
      tenantId: rv,
      staffProfileId: rvTomProfile,
      geofence: "not_checked",
      recordedByStaffProfileId: null,
      manualReason: null,
      createdAt: "2026-12-08T08:05:00.000Z",
    });

    const replay = await send("/staff-clock-events", { ...input, kind: "out" });
    expect(replay.status).toBe(200);
    expect(await replay.json()).toEqual(saved);
    expect(
      mockDb.staffClockEvents.filter((r) => r.tenantId === rv && r.clientId === input.clientId),
    ).toHaveLength(1);
    expect((await send("/staff-clock-events", input, asHelen)).status).toBe(409);

    const future = await send("/staff-clock-events", clockInput({ at: "2026-12-08T08:11:00Z" }));
    expect(future.status).toBe(422);
    expect(await future.json()).toMatchObject({ error: { details: [{ path: "at" }] } });
    expect((await send("/staff-clock-events", { ...clockInput(), method: "manual" })).status).toBe(
      422,
    );
  });
});

describe("M49 writes — leave apply and cancel", () => {
  it("applies, updates balance, blocks overlap/over-balance/unknown type, cancels", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-08T09:00:00Z"));
    const before = { ...tomBalance() };
    const applyKey = globalThis.crypto.randomUUID();
    const res = await send("/staff-leave-requests", leaveInput(), { key: applyKey });
    expect(res.status).toBe(201);
    const created = StaffLeaveRequestSchema.parse(await res.json());
    expect(created).toMatchObject({
      tenantId: rv,
      staffProfileId: rvTomProfile,
      days: 3,
      status: "pending",
      decidedByStaffProfileId: null,
      decidedAt: null,
      decisionNote: null,
    });
    expect(tomBalance()).toMatchObject({
      pending: before.pending + 3,
      available: before.available - 3,
    });

    const replayApply = await send("/staff-leave-requests", leaveInput(), { key: applyKey });
    expect(replayApply.status).toBe(201);
    expect(await replayApply.json()).toEqual(created);
    expect(tomBalance().pending).toBe(before.pending + 3);

    const halfInput = leaveInput({ from: "2026-11-10", to: "2026-11-10", halfDay: "second_half" });
    const halfRes = await send("/staff-leave-requests", halfInput);
    expect(halfRes.status).toBe(201);
    expect(StaffLeaveRequestSchema.parse(await halfRes.json()).days).toBe(0.5);

    for (const badDates of [
      { from: "2026-10-14", to: "2026-10-15" },
      { from: "2026-11-04", to: "2026-11-05" },
      { from: "2026-12-01", to: "2026-12-10" },
    ]) {
      expect((await send("/staff-leave-requests", leaveInput(badDates))).status).toBe(409);
    }

    const secret = "private-surgery-details";
    const badType = leaveInput({ leaveTypeId: STAGE5_PAY_IDS[nb].leaveType, reason: secret });
    const unknown = await send("/staff-leave-requests", badType);
    expect(unknown.status).toBe(422);
    expect(await unknown.text()).not.toContain(secret);

    const other = await send(`/staff-leave-requests/${created.id}/cancel`, undefined, asHelen);
    expect(other.status).toBe(404);

    const cancelKey = globalThis.crypto.randomUUID();
    const cancelledRes = await send(`/staff-leave-requests/${created.id}/cancel`, undefined, {
      key: cancelKey,
    });
    expect(cancelledRes.status).toBe(200);
    const cancelled = StaffLeaveRequestSchema.parse(await cancelledRes.json());
    expect(cancelled.status).toBe("cancelled");
    expect(tomBalance()).toMatchObject({
      pending: before.pending + 0.5,
      available: before.available - 0.5,
    });

    const replayCancel = await send(`/staff-leave-requests/${created.id}/cancel`, undefined, {
      key: cancelKey,
    });
    expect(replayCancel.status).toBe(200);
    expect(await replayCancel.json()).toEqual(cancelled);
    expect((await send(`/staff-leave-requests/${created.id}/cancel`)).status).toBe(409);
    expect((await send(`/staff-leave-requests/${rvLeaveId}/cancel`)).status).toBe(409);
  });
});

describe("M49 writes — leave approval and rejection", () => {
  it("approves (taken up), rejects with note only, blocks self-approval/non-pending", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-08T10:00:00Z"));
    const apply = async (from: string, to: string) =>
      StaffLeaveRequestSchema.parse(
        await (await send("/staff-leave-requests", leaveInput({ from, to }))).json(),
      );
    const req1 = await apply("2026-11-16", "2026-11-17");
    const req2 = await apply("2026-11-23", "2026-11-23");
    const before = { ...tomBalance() };

    const approveKey = globalThis.crypto.randomUUID();
    const res = await send(`/staff-leave-requests/${req1.id}/decision`, approve, {
      user: USER.rvHelen,
      key: approveKey,
    });
    expect(res.status).toBe(200);
    const approved = StaffLeaveRequestSchema.parse(await res.json());
    expect(approved).toMatchObject({
      status: "approved",
      decidedByStaffProfileId: rvHelenProfile,
      decidedAt: "2026-12-08T10:00:00.000Z",
      decisionNote: null,
    });
    expect(tomBalance()).toMatchObject({
      pending: before.pending - 2,
      taken: before.taken + 2,
      available: before.available,
    });

    const replay = await send(
      `/staff-leave-requests/${req1.id}/decision`,
      { decision: "rejected", note: "Ignored" },
      { user: USER.rvHelen, key: approveKey },
    );
    expect(replay.status).toBe(200);
    expect(await replay.json()).toEqual(approved);
    expect(tomBalance().taken).toBe(before.taken + 2);
    expect(
      (
        await send(
          `/staff-leave-requests/${req1.id}/decision`,
          { decision: "rejected", note: "Too late" },
          asHelen,
        )
      ).status,
    ).toBe(409);

    const noNote = await send(
      `/staff-leave-requests/${req2.id}/decision`,
      { decision: "rejected", note: null },
      asHelen,
    );
    expect(noNote.status).toBe(422);
    const secretNote = "confidential-cover-shortage";
    const badExtra = await send(
      `/staff-leave-requests/${req2.id}/decision`,
      { decision: "rejected", note: secretNote, extra: true },
      asHelen,
    );
    expect(badExtra.status).toBe(422);
    expect(await badExtra.text()).not.toContain(secretNote);

    const rejectRes = await send(
      `/staff-leave-requests/${req2.id}/decision`,
      { decision: "rejected", note: "Cover unavailable." },
      asHelen,
    );
    expect(rejectRes.status).toBe(200);
    expect(StaffLeaveRequestSchema.parse(await rejectRes.json())).toMatchObject({
      status: "rejected",
      decidedByStaffProfileId: rvHelenProfile,
      decisionNote: "Cover unavailable.",
    });
    expect(tomBalance()).toMatchObject({
      pending: before.pending - 3,
      available: before.available + 1,
    });

    const selfDecide = await send(`/staff-leave-requests/${lsLeaveId}/decision`, approve, {
      user: USER.lsPriya,
      tenant: ls,
    });
    expect(selfDecide.status).toBe(403);
    expect(await selfDecide.json()).toMatchObject({ error: { code: "forbidden" } });
  });
});

describe("M49 writes — access, isolation, active profile and idempotency", () => {
  it("enforces permissions, active profile, entitlement, key and 404 isolation", async () => {
    const pending = StaffLeaveRequestSchema.parse(
      await (await send("/staff-leave-requests", leaveInput())).json(),
    );
    const routes = [
      ["/staff-clock-events", clockInput(), USER.rvTom],
      ["/staff-leave-requests", leaveInput({ from: "2026-11-20", to: "2026-11-20" }), USER.rvTom],
      [`/staff-leave-requests/${pending.id}/cancel`, undefined, USER.rvTom],
      [`/staff-leave-requests/${pending.id}/decision`, approve, USER.rvHelen],
    ] as const;

    for (const [path, body, user] of routes) {
      expect((await send(path, body, { user, key: null })).status).toBe(400);
      for (const denied of [USER.rvGrace, USER.rvOliver]) {
        const res = await send(path, body, { user: denied });
        expect(res.status).toBe(403);
        expect(await res.json()).toMatchObject({ error: { code: "forbidden" } });
      }
    }
    expect((await send(`/staff-leave-requests/${pending.id}/decision`, approve)).status).toBe(403);

    for (const [path, body, user] of [
      [`/staff-leave-requests/${nbLeaveId}/cancel`, undefined, USER.rvTom],
      [`/staff-leave-requests/${nbLeaveId}/decision`, approve, USER.rvHelen],
      [`/staff-leave-requests/${hmLeaveId}/decision`, approve, USER.rvHelen],
    ] as const) {
      const res = await send(path, body, { user });
      expect(res.status).toBe(404);
      expect(await res.text()).not.toMatch(/Elena|Daniel|Personal|Planned|shift cover/i);
    }

    const tomRole = mockDb.roleProfiles.find((r) => r.id === rvTomProfile)!;
    mockDb.roleProfiles[mockDb.roleProfiles.indexOf(tomRole)] = { ...tomRole, status: "inactive" };
    expect((await send("/staff-clock-events", clockInput())).status).toBe(403);
    expect((await send("/staff-leave-requests", leaveInput())).status).toBe(403);

    mockDb.entitlements = mockDb.entitlements.filter(
      (row) => !(row.tenantId === rv && row.moduleId === "M49"),
    );
    for (const [path, body, user] of routes) {
      const res = await send(path, body, { user });
      expect(res.status).toBe(403);
      expect(await res.json()).toMatchObject({ error: { code: "module_disabled" } });
    }
  });
});
