import {
  EmergencyAiDraftSchema,
  EmergencyBroadcastSchema,
  EmergencyEventSchema,
} from "@nexus/contracts";
import { setupServer } from "msw/node";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { readViewer } from "../context";
import { mockDb, resetMockDb } from "../db";
import { EMERGENCY_AI_DRAFT, EMERGENCY_EVENT, TENANT, USER } from "../fixtures";
import { m85WriteHandlers } from "./m85-writes";
import { API_BASE } from "./route";

const server = setupServer(...m85WriteHandlers);
const base = `http://localhost${API_BASE}`;
const tenantId = TENANT.riverside;
const now = "2027-01-15T10:00:00.000Z";
const offline = () => ({ clientId: globalThis.crypto.randomUUID(), deviceId: null });
const drill = { campusId: null, kind: "fire", mode: "drill", title: "Fire drill", ...offline() };
const start = "/emergency-events";
const event = EMERGENCY_EVENT.rvStorm;
const draft = EMERGENCY_AI_DRAFT.rvStormAccepted;
const decide = `/emergency-ai-drafts/${draft}/decide`;

beforeAll(() => server.listen());
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(now));
});
afterEach(() => {
  vi.useRealTimers();
  resetMockDb();
});
afterAll(() => server.close());

function headers(userId: string) {
  return { "X-Nexus-Tenant": tenantId, "X-Nexus-User": userId };
}

function post(path: string, body?: unknown, options: { user?: string; key?: string } = {}) {
  const { user = USER.rvHelen, key = globalThis.crypto.randomUUID() } = options;
  return fetch(base + path, {
    method: "POST",
    headers: {
      ...headers(user),
      "Content-Type": "application/json",
      "Idempotency-Key": key,
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

function userWith(role: "teacher" | "guardian") {
  const user = Object.values(USER).find((id) => {
    try {
      const viewer = readViewer(new Request(base, { headers: headers(id) }));
      return (
        viewer.permissions.has("m85.emergency.read") &&
        !viewer.permissions.has("m85.emergency.manage") &&
        viewer.permissions.has("m85.muster.record") === (role === "teacher") &&
        mockDb.roleProfiles.some(
          (profile) =>
            profile.tenantId === tenantId &&
            profile.personId === viewer.personId &&
            profile.kind === (role === "teacher" ? "staff" : "guardian"),
        )
      );
    } catch {
      return false;
    }
  });
  expect(user).toBeDefined();
  return user!;
}

describe("M85 online writes", () => {
  it("starts and ends a drill, rejects overlaps, and replays each operation once", async () => {
    const before = mockDb.emergencyEvents.length;
    const created = await post(start, drill, { key: "same-key" });
    expect(created.status).toBe(201);
    const record = EmergencyEventSchema.parse(await created.json());
    expect(record).toMatchObject({ status: "active", startedAt: now, tenantId });
    const replay = await post(start, drill, { key: "same-key" });
    expect(replay.status).toBe(200);
    expect(await replay.json()).toEqual(record);
    expect(mockDb.emergencyEvents).toHaveLength(before + 1);
    expect((await post(start, drill)).status).toBe(200);
    expect((await post(start, { ...drill, deviceId: "other" }, { key: "same-key" })).status).toBe(
      409,
    );
    expect((await post(start, { ...drill, ...offline() })).status).toBe(409);

    const endPath = `${start}/${record.id}/end`;
    const finish = offline();
    const ended = await post(endPath, finish, { key: "same-key" });
    expect(ended.status).toBe(200);
    expect(EmergencyEventSchema.parse(await ended.json())).toMatchObject({
      status: "ended",
      endedAt: now,
    });
    expect((await post(endPath, finish, { key: "same-key" })).status).toBe(200);
    expect((await post(endPath, finish)).status).toBe(200);
    expect((await post(endPath, { ...finish, deviceId: "other" })).status).toBe(409);
    expect((await post(endPath, offline())).status).toBe(409);
  });

  it("sends a broadcast only with a matching draft that a person accepted", async () => {
    const eventIndex = mockDb.emergencyEvents.findIndex((row) => row.id === event);
    const seededEvent = mockDb.emergencyEvents[eventIndex]!;
    mockDb.emergencyEvents[eventIndex] = { ...seededEvent, status: "active", endedAt: null };
    const draftIndex = mockDb.emergencyAiDrafts.findIndex((row) => row.id === draft);
    const seededDraft = mockDb.emergencyAiDrafts[draftIndex]!;
    mockDb.emergencyAiDrafts[draftIndex] = {
      ...seededDraft,
      decision: "pending",
      decidedAt: null,
      decidedByStaffProfileId: null,
    };
    const body = {
      eventId: event,
      channels: ["push"],
      audiences: ["guardians"],
      message: seededDraft.text,
      aiDraftId: draft,
    };
    expect((await post("/emergency-broadcasts", body)).status).toBe(422);
    expect((await post(decide, { decision: "edited" })).status).toBe(422);
    const accepted = await post(decide, { decision: "accepted" });
    expect(accepted.status).toBe(200);
    expect(EmergencyAiDraftSchema.parse(await accepted.json())).toMatchObject({
      decision: "accepted",
      decidedAt: now,
    });
    expect((await post(decide, { decision: "rejected" })).status).toBe(409);
    const mismatch = await post("/emergency-broadcasts", { ...body, message: "Different" });
    expect(mismatch.status).toBe(422);
    const sent = await post("/emergency-broadcasts", body);
    expect(sent.status).toBe(201);
    expect(EmergencyBroadcastSchema.parse(await sent.json())).toMatchObject({
      ...body,
      sentAt: now,
      delivered: 0,
      failed: 0,
    });
    expect((await post(`${start}/${event}/end`, offline())).status).toBe(200);
    expect((await post("/emergency-broadcasts", body)).status).toBe(409);
  });

  it("appends a crisis log entry and rejects additions to a cancelled event", async () => {
    const created = await post(start, drill);
    const { id } = EmergencyEventSchema.parse(await created.json());
    const entry = { eventId: id, kind: "update", text: "Assembly complete." };
    const log = await post("/crisis-log", entry);
    expect(log.status).toBe(201);
    expect(await log.json()).toMatchObject({ ...entry, at: now, tenantId });
    expect((await post(`${start}/${id}/cancel`, offline())).status).toBe(200);
    expect((await post("/crisis-log", entry)).status).toBe(409);
  });

  it.each(["teacher", "guardian"] as const)("denies a %s every online write", async (role) => {
    const user = userWith(role);
    const paths = [
      start,
      `${start}/${event}/end`,
      `${start}/${event}/cancel`,
      "/emergency-broadcasts",
      "/crisis-log",
      decide,
    ];
    for (const path of paths) expect((await post(path, {}, { user })).status).toBe(403);
  });

  it("enforces entitlement and requires the viewer's own active staff profile", async () => {
    const index = mockDb.entitlements.findIndex(
      (row) => row.tenantId === tenantId && row.moduleId === "M85",
    );
    const [entitlement] = mockDb.entitlements.splice(index, 1);
    const disabled = await post(start, drill);
    expect(disabled.status).toBe(403);
    expect(await disabled.json()).toMatchObject({ error: { code: "module_disabled" } });
    mockDb.entitlements.push(entitlement!);

    const viewer = readViewer(new Request(base, { headers: headers(USER.rvHelen) }));
    for (let i = mockDb.roleProfiles.length - 1; i >= 0; i -= 1) {
      const row = mockDb.roleProfiles[i]!;
      if (row.tenantId === tenantId && row.personId === viewer.personId && row.kind === "staff") {
        mockDb.roleProfiles.splice(i, 1);
      }
    }
    expect((await post(start, drill)).status).toBe(403);
  });

  it("hides another tenant's event and redacts invalid values", async () => {
    const other = mockDb.emergencyEvents.find((row) => row.tenantId !== tenantId)!;
    const response = await post("/emergency-broadcasts", {
      eventId: other.id,
      channels: ["push"],
      audiences: ["staff"],
      message: "Private message",
      aiDraftId: null,
    });
    expect(response.status).toBe(404);
    const error = await response.text();
    expect(error).not.toContain(other.title);
    expect(error).not.toContain("Private message");
    const invalid = await post(start, { ...drill, mode: "Private mode" });
    expect(invalid.status).toBe(422);
    const fields = await invalid.text();
    expect(fields).toContain("mode");
    expect(fields).not.toContain("Private mode");
    expect((await post(start, drill, { key: "" })).status).toBe(400);
  });
});
