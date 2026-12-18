import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { MOCK_HEADER, ofTenant } from "../context";
import { mockDb, resetMockDb } from "../db";
import { LEARNER, TENANT, USER } from "../fixtures";
import { server } from "../node";

const tenantId = TENANT.riverside;
function post(path: string, body: unknown, user: string = USER.rvHelen) {
  return fetch("http://localhost/api/v1" + path, {
    method: "POST",
    headers: {
      [MOCK_HEADER.tenant]: tenantId,
      [MOCK_HEADER.user]: user,
      "Content-Type": "application/json",
      "Idempotency-Key": crypto.randomUUID(),
    },
    body: JSON.stringify(body),
  });
}
beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  server.resetHandlers();
  resetMockDb();
});
afterAll(() => server.close());
function enable() {
  mockDb.entitlements.push({
    tenantId,
    moduleId: "M53",
    enabled: true,
    source: "plan",
    expiresAt: null,
  });
}

describe("M53 boarder writes", () => {
  it("deduplicates roll calls and marks and rejects another device", async () => {
    enable();
    const allocation = ofTenant(mockDb.bedAllocations, tenantId).find(
      (a) => a.status === "active",
    )!;
    const room = mockDb.hostelRooms.find((r) => r.id === allocation.roomId)!;
    const call = {
      blockId: room.blockId,
      kind: "night",
      takenAt: new Date().toISOString(),
      clientId: crypto.randomUUID(),
      deviceId: "dev-test",
    };
    const created = await post("/roll-calls", call);
    expect(created.status).toBe(201);
    const row = await created.json();
    expect((await post("/roll-calls", call)).status).toBe(200);
    expect((await post("/roll-calls", { ...call, deviceId: "other" })).status).toBe(409);
    const mark = {
      rollCallId: row.id,
      learnerId: allocation.learnerId,
      status: "present",
      at: call.takenAt,
      clientId: crypto.randomUUID(),
      deviceId: call.deviceId,
    };
    expect((await post("/roll-call-marks", mark)).status).toBe(201);
    expect((await post("/roll-call-marks", mark)).status).toBe(200);
    expect((await post("/roll-call-marks", { ...mark, deviceId: "other" })).status).toBe(409);
    expect(mockDb.rollCallMarks.filter((m) => m.clientId === mark.clientId)).toHaveLength(1);
  });

  it("limits a warden to assigned blocks and allocated learners", async () => {
    enable();
    const user = mockDb.users.find((r) => r.id === USER.rvTom)!;
    const staff = mockDb.roleProfiles.find(
      (r) => r.personId === user.personId && r.kind === "staff" && r.status === "active",
    )!;
    const allocation = ofTenant(mockDb.bedAllocations, tenantId).find(
      (a) => a.status === "active",
    )!;
    const room = mockDb.hostelRooms.find((r) => r.id === allocation.roomId)!;
    for (const block of ofTenant(mockDb.hostelBlocks, tenantId)) {
      block.wardenStaffProfileIds =
        block.id === room.blockId
          ? [staff.id]
          : block.wardenStaffProfileIds.filter((id) => id !== staff.id);
    }
    const other = ofTenant(mockDb.hostelBlocks, tenantId).find((r) => r.id !== room.blockId)!;
    const call = {
      blockId: room.blockId,
      kind: "night",
      takenAt: new Date().toISOString(),
      clientId: crypto.randomUUID(),
      deviceId: "dev-warden",
    };
    expect((await post("/roll-calls", { ...call, blockId: other.id }, user.id)).status).toBe(404);
    const created = await post("/roll-calls", call, user.id);
    expect(created.status).toBe(201);
    const row = await created.json();
    const unallocated = ofTenant(mockDb.learners, tenantId).find(
      (l) =>
        !mockDb.bedAllocations.some(
          (a) => a.tenantId === tenantId && a.status === "active" && a.learnerId === l.id,
        ),
    )!;
    const mark = {
      rollCallId: row.id,
      learnerId: unallocated.id,
      status: "present",
      at: call.takenAt,
      clientId: crypto.randomUUID(),
      deviceId: call.deviceId,
    };
    expect((await post("/roll-call-marks", mark, user.id)).status).toBe(409);
    expect(
      (await post("/roll-call-marks", { ...mark, learnerId: allocation.learnerId }, user.id))
        .status,
    ).toBe(201);
  });

  it("requires guardian approval before deciding a minor's pass", async () => {
    enable();
    const guardian = mockDb.roleProfiles.find(
      (r) => r.tenantId === tenantId && r.kind === "guardian",
    )!;
    const request = {
      learnerId: LEARNER.rvOliver,
      reason: "Private trip",
      leaveAt: "2026-12-19T09:00:00Z",
      returnBy: "2026-12-20T09:00:00Z",
      collectorKind: "guardian",
      collectorRefId: guardian.id,
    };
    expect(
      (await post("/out-passes", { ...request, learnerId: LEARNER.rvLeo }, USER.rvGrace)).status,
    ).toBe(404);
    const created = await post("/out-passes", request, USER.rvGrace);
    expect(created.status).toBe(201);
    const pass = await created.json();
    const decide = "/out-passes/" + pass.id + "/decide";
    expect((await post(decide, { decision: "approved" })).status).toBe(409);
    expect(
      (await post("/out-passes/" + pass.id + "/guardian-approve", {}, USER.rvGrace)).status,
    ).toBe(200);
    expect((await post(decide, { decision: "approved" })).status).toBe(200);
    expect((await post(decide, { decision: "approved" })).status).toBe(409);
    const events = mockDb.auditEvents.filter((a) => a.moduleId === "M53");
    expect(JSON.stringify(events)).not.toContain(request.reason);
    expect(JSON.stringify(events)).not.toContain(request.learnerId);
  });
});
