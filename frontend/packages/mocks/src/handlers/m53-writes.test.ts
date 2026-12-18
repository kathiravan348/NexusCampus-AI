import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { MOCK_HEADER, ofTenant } from "../context";
import { mockDb, resetMockDb } from "../db";
import { LEARNER, TENANT, USER } from "../fixtures";
import { server } from "../node";

const tenantId = TENANT.riverside;
function send(
  path: string,
  body: unknown,
  method = "POST",
  key = crypto.randomUUID(),
  user: string = USER.rvHelen,
) {
  return fetch("http://localhost/api/v1" + path, {
    method,
    headers: {
      [MOCK_HEADER.tenant]: tenantId,
      [MOCK_HEADER.user]: user,
      "Content-Type": "application/json",
      "Idempotency-Key": key,
    },
    body: JSON.stringify(body),
  });
}
function enable() {
  mockDb.entitlements.push({
    tenantId,
    moduleId: "M53",
    enabled: true,
    source: "plan",
    expiresAt: null,
  });
}
beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  server.resetHandlers();
  resetMockDb();
});
afterAll(() => server.close());

describe("M53 management writes", () => {
  it("creates catalog rows, replays creation, and enforces room numbering", async () => {
    enable();
    const { campusId, name, gender, wardenStaffProfileIds, active } = ofTenant(
      mockDb.hostelBlocks,
      tenantId,
    )[0]!;
    const body = { campusId, name, gender, wardenStaffProfileIds, active };
    const before = mockDb.auditEvents.length;
    const key = crypto.randomUUID();
    const created = await send("/hostel-blocks", body, "POST", key);
    expect(created.status).toBe(201);
    const block = await created.json();
    expect(await (await send("/hostel-blocks", body, "POST", key)).json()).toEqual(block);
    const room = {
      blockId: block.id,
      number: "new-1",
      floor: 1,
      beds: 2,
      accessible: true,
      active: true,
    };
    expect((await send("/hostel-rooms", room)).status).toBe(201);
    expect((await send("/hostel-rooms", room)).status).toBe(409);
    expect(mockDb.auditEvents.slice(before)).toHaveLength(2);
  });

  it("rejects occupied beds and learners, shrinks safely and ends an allocation", async () => {
    enable();
    const allocation = ofTenant(mockDb.bedAllocations, tenantId).find(
      (a) => a.status === "active",
    )!;
    const room = mockDb.hostelRooms.find((r) => r.id === allocation.roomId)!;
    const body = {
      roomId: room.id,
      bedNumber: allocation.bedNumber,
      learnerId: allocation.learnerId,
      fromDate: "2026-01-01",
      toDate: null,
    };
    expect((await send("/bed-allocations", body)).status).toBe(409);
    expect((await send("/bed-allocations", { ...body, bedNumber: room.beds + 1 })).status).toBe(
      422,
    );
    expect(
      (await send("/bed-allocations/" + allocation.id + "/end", { endedReason: "Moved" })).status,
    ).toBe(200);
    expect((await send("/bed-allocations", body)).status).toBe(201);
  });

  it("rejects room shrinkage and a mess plan without an allocation in its block", async () => {
    enable();
    const allocation = ofTenant(mockDb.bedAllocations, tenantId).find(
      (a) => a.status === "active",
    )!;
    const room = mockDb.hostelRooms.find((r) => r.id === allocation.roomId)!;
    allocation.bedNumber = 2;
    room.beds = 2;
    const { id, blockId, number, floor, accessible, active } = room;
    const body = { blockId, number, floor, accessible, active };
    expect(
      (await send("/hostel-rooms/" + id, { ...body, beds: allocation.bedNumber - 1 }, "PATCH"))
        .status,
    ).toBe(409);
    const other = ofTenant(mockDb.hostelBlocks, tenantId).find((b) => b.id !== room.blockId)!;
    expect(
      (
        await send("/mess-subscriptions", {
          learnerId: allocation.learnerId,
          blockId: other.id,
          services: ["lunch"],
          fromDate: "2026-01-01",
          toDate: "2026-12-31",
          dietTags: [],
        })
      ).status,
    ).toBe(409);
  });

  it("decides a pending suggestion once", async () => {
    enable();
    const suggestion = ofTenant(mockDb.allocationSuggestions, tenantId).find(
      (a) => a.decision === "pending",
    )!;
    const path = "/allocation-suggestions/" + suggestion.id + "/decide";
    const count = mockDb.bedAllocations.length;
    expect((await send(path, { decision: "accepted" })).status).toBe(200);
    expect((await send(path, { decision: "accepted" })).status).toBe(409);
    expect(mockDb.bedAllocations).toHaveLength(count);
  });

  it("denies management and approval writes to teachers and learners before reading the body", async () => {
    enable();
    const learner = mockDb.learners.find((l) => l.id === LEARNER.rvOliver)!;
    const user = mockDb.users.find(
      (u) => u.tenantId === tenantId && u.personId === learner.personId,
    )!;
    for (const actor of [USER.rvTom, user.id]) {
      for (const [path, method] of [
        ["/hostel-blocks", "POST"],
        ["/hostel-blocks/missing", "PATCH"],
        ["/hostel-rooms", "POST"],
        ["/hostel-rooms/missing", "PATCH"],
        ["/bed-allocations", "POST"],
        ["/bed-allocations/missing/end", "POST"],
        ["/mess-subscriptions", "POST"],
        ["/mess-subscriptions/missing", "PATCH"],
        ["/allocation-suggestions/missing/decide", "POST"],
        ["/out-passes/missing/decide", "POST"],
      ] as const) {
        expect((await send(path, {}, method, crypto.randomUUID(), actor)).status).toBe(403);
      }
    }
  });

  it("denies access without entitlement", async () => {
    for (const entitlement of mockDb.entitlements) {
      if (entitlement.tenantId === tenantId && entitlement.moduleId === "M53")
        entitlement.enabled = false;
    }
    expect((await send("/hostel-blocks", {})).status).toBe(403);
  });
});
