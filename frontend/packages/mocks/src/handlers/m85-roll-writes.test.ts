import { MusterEntrySchema, ReunificationSchema } from "@nexus/contracts";
import { setupServer } from "msw/node";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { readViewer } from "../context";
import { mockDb, resetMockDb } from "../db";
import { EMERGENCY_EVENT, LEARNER, TENANT, USER } from "../fixtures";
import { AUTHORISED_PICKUPS, GUARDIAN_RELATIONSHIPS } from "../fixtures/families";
import { m85RollWriteHandlers } from "./m85-roll-writes";
import { API_BASE } from "./route";

const server = setupServer(...m85RollWriteHandlers);
const base = `http://localhost${API_BASE}`;
const tenantId = TENANT.riverside;
const eventId = "emergency-event-test-roll";
const musterPath = "/muster-entries";
const releasePath = "/reunifications";

beforeAll(() => server.listen());
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2027-01-15T10:00:00.000Z"));
  const storm = mockDb.emergencyEvents.find((row) => row.id === EMERGENCY_EVENT.rvStorm)!;
  mockDb.emergencyEvents.push({
    ...storm,
    id: eventId,
    status: "active",
    endedAt: null,
  });
});
afterEach(() => {
  vi.useRealTimers();
  resetMockDb();
});
afterAll(() => server.close());

function headers(userId: string) {
  return { "X-Nexus-Tenant": tenantId, "X-Nexus-User": userId };
}

function post(path: string, body: unknown, user: string = USER.rvHelen) {
  return fetch(base + path, {
    method: "POST",
    headers: { ...headers(user), "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

function otherUser(role: "teacher" | "guardian") {
  const user = Object.values(USER).find((id) => {
    try {
      const viewer = readViewer(new Request(base, { headers: headers(id) }));
      return (
        viewer.permissions.has("m85.emergency.read") &&
        !viewer.permissions.has("m85.emergency.manage") &&
        viewer.permissions.has("m85.muster.record") === (role === "teacher") &&
        mockDb.roleProfiles.some(
          (row) =>
            row.tenantId === tenantId &&
            row.personId === viewer.personId &&
            row.kind === (role === "teacher" ? "staff" : "guardian"),
        )
      );
    } catch {
      return false;
    }
  });
  expect(user).toBeDefined();
  return user!;
}

function input() {
  const learner = mockDb.learners.find((row) => row.id === LEARNER.rvOliver)!;
  const profile = mockDb.roleProfiles.find(
    (row) =>
      row.tenantId === tenantId && row.personId === learner.personId && row.kind === "learner",
  )!;
  const guardian = GUARDIAN_RELATIONSHIPS.find(
    (row) => row.tenantId === tenantId && row.learnerPersonId === learner.personId,
  )!;
  const at = new Date().toISOString();
  return {
    mark: {
      clientId: globalThis.crypto.randomUUID(),
      eventId,
      personKind: "learner",
      personRefId: profile.id,
      status: "safe",
      assemblyPoint: null,
      at,
      deviceId: "test-tablet",
    },
    release: {
      clientId: globalThis.crypto.randomUUID(),
      eventId,
      learnerId: learner.id,
      collectorKind: "guardian",
      collectorRefId: guardian.guardianPersonId,
      verification: "photo_id",
      releasedAt: at,
      deviceId: "test-tablet",
    },
  };
}

describe("M85 roll writes", () => {
  it("records a teacher's mark once and rejects reuse by a different actor", async () => {
    const teacher = otherUser("teacher");
    const { mark } = input();
    const before = mockDb.musterEntries.length;
    const created = await post(musterPath, mark, teacher);
    expect(created.status).toBe(201);
    const saved = MusterEntrySchema.parse(await created.json());
    const viewer = readViewer(new Request(base, { headers: headers(teacher) }));
    const actor = mockDb.roleProfiles.find((row) => row.id === saved.recordedByStaffProfileId);
    expect(actor).toMatchObject({ personId: viewer.personId, kind: "staff" });
    const replay = await post(musterPath, mark, teacher);
    expect(replay.status).toBe(200);
    expect(await replay.json()).toEqual(saved);
    expect((await post(musterPath, mark)).status).toBe(409);
    expect(mockDb.musterEntries).toHaveLength(before + 1);
  });

  it("requires a linked guardian and a reunification before the learner's release mark", async () => {
    const { mark, release } = input();
    const released = { ...mark, status: "released" };
    expect((await post(musterPath, released)).status).toBe(422);
    const unlinked = await post(releasePath, { ...release, collectorRefId: "unlinked-guardian" });
    expect(unlinked.status).toBe(422);
    const created = await post(releasePath, release);
    expect(created.status).toBe(201);
    const saved = ReunificationSchema.parse(await created.json());
    const replay = await post(releasePath, release);
    expect(replay.status).toBe(200);
    expect(await replay.json()).toEqual(saved);
    const duplicate = await post(releasePath, {
      ...release,
      clientId: globalThis.crypto.randomUUID(),
    });
    expect(duplicate.status).toBe(409);
    expect((await post(musterPath, released)).status).toBe(201);
  });

  it("requires an authorised pickup for the same learner on the release date", async () => {
    const { release } = input();
    const pickup = AUTHORISED_PICKUPS.find((row) => row.tenantId === tenantId)!;
    const learner = mockDb.learners.find(
      (row) => row.tenantId === tenantId && row.personId === pickup.learnerPersonId,
    )!;
    const body = { ...release, collectorKind: "authorised_person", collectorRefId: pickup.id };
    expect((await post(releasePath, body)).status).toBe(422);
    const beforeAuthorisation = await post(releasePath, {
      ...body,
      learnerId: learner.id,
      releasedAt: "2000-01-01T12:00:00Z",
    });
    expect(beforeAuthorisation.status).toBe(422);
    expect((await post(releasePath, { ...body, learnerId: learner.id })).status).toBe(201);
  });

  it("accepts late uploads of marks captured within the event window", async () => {
    const { mark } = input();
    const index = mockDb.emergencyEvents.findIndex((row) => row.id === eventId);
    const event = mockDb.emergencyEvents[index]!;
    expect((await post(musterPath, { ...mark, at: "2027-01-15T10:05:01Z" })).status).toBe(422);
    expect((await post(musterPath, { ...mark, at: "2000-01-01T00:00:00Z" })).status).toBe(422);
    const endedAt = "2027-01-15T09:59:00Z";
    mockDb.emergencyEvents[index] = { ...event, status: "ended", endedAt };
    expect((await post(musterPath, mark)).status).toBe(422);
    expect((await post(musterPath, { ...mark, at: endedAt })).status).toBe(201);
    mockDb.emergencyEvents[index] = { ...event, status: "cancelled", endedAt };
    const cancelled = await post(musterPath, { ...mark, clientId: globalThis.crypto.randomUUID() });
    expect(cancelled.status).toBe(409);
  });

  it("denies guardians both roll writes and hides another tenant's event", async () => {
    const guardian = otherUser("guardian");
    const { mark, release } = input();
    expect((await post(musterPath, mark, guardian)).status).toBe(403);
    expect((await post(releasePath, release, guardian)).status).toBe(403);
    const other = mockDb.emergencyEvents.find((row) => row.tenantId !== tenantId)!;
    const response = await post(musterPath, { ...mark, eventId: other.id });
    expect(response.status).toBe(404);
    expect(await response.text()).not.toContain(other.title);
  });
});
