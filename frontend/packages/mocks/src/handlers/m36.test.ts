import {
  LiveJoinSchema,
  LiveRecordingSchema,
  LiveSessionSchema,
  LiveSummarySchema,
  pageSchema,
  type LiveSessionInput,
} from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { MOCK_HEADER, permissionsOf } from "../context";
import { mockDb, resetMockDb } from "../db";
import { TENANT, USER } from "../fixtures";
import { roleId, type SystemRoleKey } from "../fixtures/ids";
import { server } from "../node";
import type { Parser } from "./route";
const tenant = TENANT.riverside;
const base = "http://localhost/api/v1/live-sessions";
const now = "2026-11-29T12:00:00.000Z";
function headers(userId: string, tenantId: string) {
  return new Headers({ [MOCK_HEADER.tenant]: tenantId, [MOCK_HEADER.user]: userId });
}
function get(path = "", userId: string = USER.rvHelen, tenantId: string = tenant) {
  return fetch(base + path, { headers: headers(userId, tenantId) });
}
function post(path: string, key: string | null, body?: unknown) {
  const requestHeaders = headers(USER.rvHelen, tenant);
  if (key !== null) requestHeaders.set("Idempotency-Key", key);
  const json = JSON.stringify(body);
  if (json !== undefined) requestHeaders.set("Content-Type", "application/json");
  return fetch(base + path, { method: "POST", headers: requestHeaders, body: json ?? null });
}

function signInAs(profileId: string, role: SystemRoleKey) {
  const profile = mockDb.roleProfiles.find((row) => row.id === profileId)!;
  const user = mockDb.users.find((row) => row.id === USER.rvHelen)!;
  user.personId = profile.personId;
  const assignment = mockDb.roleAssignments.find((row) => row.userId === user.id)!;
  mockDb.roleAssignments = mockDb.roleAssignments.filter((row) => row.userId !== user.id);
  mockDb.roleAssignments.push({ ...assignment, roleId: roleId(tenant, role) });
}

function riverside() {
  const sessions = mockDb.liveSessions.filter((row) => row.tenantId === tenant);
  const summary = mockDb.liveSummaries.find((row) => row.tenantId === tenant)!;
  const math = sessions.find((row) => row.id === summary.sessionId)!;
  const deleted = mockDb.liveRecordings.find(
    (row) => row.tenantId === tenant && row.status === "deleted",
  )!;
  const english = sessions.find((row) => row.id === deleted.sessionId)!;
  const y9 = sessions.find((row) => row.status === "live")!;
  const ready = mockDb.liveRecordings.find((row) => row.sessionId === math.id)!;
  const joins = mockDb.liveJoins.filter((row) => row.sessionId === math.id);
  const member = joins.find((row) => row.role === "participant")!;
  const host = joins.find((row) => row.role === "host")!;
  return { sessions, summary, math, english, y9, ready, deleted, joins, member, host };
}

async function parse<T>(response: Response, schema: Parser<T>, status = 200): Promise<T> {
  expect(response.status).toBe(status);
  return schema.parse(await response.json());
}
const sessionPage = pageSchema(LiveSessionSchema);
const joinPage = pageSchema(LiveJoinSchema);
const recordingPage = pageSchema(LiveRecordingSchema);
async function items<T>(path: string, schema: Parser<{ items: T[] }>) {
  return (await parse(await get(path), schema)).items;
}
function draftSummary(summary: ReturnType<typeof riverside>["summary"]) {
  const status = "draft" as const;
  return { ...summary, status, publishedByStaffProfileId: null, publishedAt: null };
}
function withReadVariants() {
  const rv = riverside();
  const adHoc = { ...rv.math, id: "lvs-rv-adhoc", courseSpaceId: null };
  const engDraft = draftSummary({
    ...rv.summary,
    id: "lsm-rv-eng-draft",
    sessionId: rv.english.id,
    recordingId: rv.deleted.id,
  });
  mockDb.liveSessions.push(adHoc);
  mockDb.liveSummaries.push(engDraft);
  return { ...rv, adHoc, engDraft };
}
beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  vi.useRealTimers();
  server.resetHandlers();
  resetMockDb();
});
afterAll(() => server.close());

describe("M36 read handlers", () => {
  it("serves all M36 endpoints and draft summaries to an admin", async () => {
    const { sessions, summary, math, english, ready, deleted, joins } = riverside();
    expect(await items("", sessionPage)).toEqual(sessions);
    expect(await items(`?courseSpaceId=${math.courseSpaceId}`, sessionPage)).toEqual(
      sessions.filter((row) => row.courseSpaceId === math.courseSpaceId),
    );
    expect(await parse(await get(`/${math.id}`), LiveSessionSchema)).toEqual(math);
    expect(await items(`/${math.id}/joins`, joinPage)).toEqual(joins);
    expect(await items(`/${math.id}/recordings`, recordingPage)).toEqual([ready]);
    expect(await items(`/${english.id}/recordings`, recordingPage)).toEqual([deleted]);
    expect(await parse(await get(`/${math.id}/summary`), LiveSummarySchema)).toEqual(summary);
    const northbridge = TENANT.northbridge;
    const draft = mockDb.liveSummaries.find(
      (row) => row.tenantId === northbridge && row.status === "draft",
    )!;
    const admin = mockDb.users.find(
      (row) => row.tenantId === northbridge && permissionsOf(row.id).has("m30.course.manage"),
    )!;
    const response = await get(`/${draft.sessionId}/summary`, admin.id, northbridge);
    expect(await parse(response, LiveSummarySchema)).toEqual(draft);
  });

  it("restricts space-less sessions to admin and lets space staff see drafts", async () => {
    const { math, english, adHoc, engDraft, joins, deleted, host } = withReadVariants();
    expect(await parse(await get(`/${adHoc.id}`), LiveSessionSchema)).toEqual(adHoc);
    signInAs(host.profileId, "owner");
    expect(await parse(await get(`/${adHoc.id}`), LiveSessionSchema)).toEqual(adHoc);
    signInAs(host.profileId, "teacher");
    expect(await items("", sessionPage)).not.toContainEqual(adHoc);
    expect((await get(`/${adHoc.id}`)).status).toBe(404);
    expect(await items(`/${math.id}/joins`, joinPage)).toEqual(joins);
    expect(await items(`/${english.id}/recordings`, recordingPage)).toEqual([deleted]);
    const summary = await parse(await get(`/${english.id}/summary`), LiveSummarySchema);
    expect(summary).toEqual(engDraft);
  });

  it("limits learners to own joins, ready recordings and published summaries", async () => {
    const { math, english, y9, summary, adHoc, member, ready } = withReadVariants();
    mockDb.liveRecordings.push(
      { ...ready, id: "lvr-rv-hidden", visibleToLearners: false },
      { ...ready, id: "lvr-rv-processing", status: "processing", visibleToLearners: true },
    );
    signInAs(member.profileId, "learner");
    const ids = (await items("", sessionPage)).map((row) => row.id);
    expect(ids).toContain(math.id);
    expect(ids).not.toContain(y9.id);
    expect(ids).not.toContain(adHoc.id);
    for (const path of [`/${y9.id}`, `/${adHoc.id}`, `?courseSpaceId=${y9.courseSpaceId}`]) {
      expect((await get(path)).status).toBe(404);
    }
    expect(await items(`/${math.id}/joins`, joinPage)).toEqual([member]);
    expect(await items(`/${math.id}/recordings`, recordingPage)).toEqual([ready]);
    expect(await items(`/${english.id}/recordings`, recordingPage)).toEqual([]);
    expect(await parse(await get(`/${math.id}/summary`), LiveSummarySchema)).toEqual(summary);
    expect((await get(`/${english.id}/summary`)).status).toBe(404);
  });

  it("denies guardians and keeps foreign course spaces and sessions private", async () => {
    const { math, member } = riverside();
    signInAs(member.profileId, "guardian");
    for (const suffix of ["", "/joins", "/recordings", "/summary"]) {
      const path = `/${math.id}${suffix}`;
      const forbidden = await get(path);
      expect(forbidden.status).toBe(403);
      expect(await forbidden.json()).toMatchObject({ error: { code: "forbidden" } });
      expect((await get(path, USER.lsPriya, TENANT.littleSteps)).status).toBe(404);
    }
    expect((await get()).status).toBe(403);
    const foreignSpace = await get(
      `?courseSpaceId=${math.courseSpaceId}`,
      USER.lsPriya,
      TENANT.littleSteps,
    );
    expect(foreignSpace.status).toBe(404);
  });

  it("requires M36 permission and module entitlement", async () => {
    mockDb.roleAssignments = mockDb.roleAssignments.filter((row) => row.userId !== USER.rvHelen);
    const forbidden = await get();
    expect(forbidden.status).toBe(403);
    expect(await forbidden.json()).toMatchObject({ error: { code: "forbidden" } });
    resetMockDb();
    mockDb.entitlements = mockDb.entitlements.filter(
      (row) => row.tenantId !== tenant || row.moduleId !== "M36",
    );
    for (const response of [await get(), await post("", "disabled")]) {
      expect(response.status).toBe(403);
      expect(await response.json()).toMatchObject({ error: { code: "module_disabled" } });
    }
  });
});
function schedulingInput(): LiveSessionInput {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(now));
  const { math, host } = riverside();
  signInAs(host.profileId, "teacher");
  return {
    courseSpaceId: math.courseSpaceId,
    title: "Fractions revision",
    scheduledStart: "2026-11-30T12:00:00Z",
    scheduledEnd: "2026-11-30T13:00:00Z",
    hostStaffProfileIds: [host.profileId],
    recordingEnabled: false,
    attendanceFromJoins: true,
  };
}
async function expectInvalid(response: Response, path: string, title: string) {
  expect(response.status).toBe(422);
  const body: unknown = await response.json();
  expect(body).toMatchObject({ error: { code: "invalid_request", details: [{ path }] } });
  expect(JSON.stringify(body)).not.toContain(title);
}
describe("M36 write handlers", () => {
  it("stores and replays a scheduled session for a teacher", async () => {
    const input = schedulingInput();
    const session = await parse(await post("", "schedule", input), LiveSessionSchema, 201);
    expect(session).toEqual({
      ...input,
      id: session.id,
      tenantId: tenant,
      provider: "demo",
      status: "scheduled",
      timetableSlotId: null,
      externalMeetingId: null,
      actualStart: null,
      actualEnd: null,
      createdAt: now,
      updatedAt: now,
    });
    expect(await parse(await post("", "schedule", input), LiveSessionSchema)).toEqual(session);
    expect(mockDb.liveSessions.filter((row) => row.id === session.id)).toEqual([session]);
  });

  it("requires a key, a host role and an assigned course space", async () => {
    const input = schedulingInput();
    const { member, y9 } = riverside();
    mockDb.courseSpaces.find((row) => row.id === y9.courseSpaceId)!.staffProfileIds = [];
    const foreignSpace = mockDb.courseSpaces.find((row) => row.tenantId !== tenant)!;
    expect((await post("", null, input)).status).toBe(400);
    const foreign = await post("", "foreign", { ...input, courseSpaceId: foreignSpace.id });
    expect(foreign.status).toBe(404);
    for (const courseSpaceId of [y9.courseSpaceId, null]) {
      expect((await post("", "space", { ...input, courseSpaceId })).status).toBe(403);
    }
    for (const role of ["learner", "guardian"] as const) {
      signInAs(member.profileId, role);
      expect((await post("", "role", input)).status).toBe(403);
    }
  });

  it("returns safe field errors for bad starts, hosts and extra body fields", async () => {
    const input = schedulingInput();
    const foreign = mockDb.roleProfiles.find((row) => row.tenantId !== tenant)!;
    const host = mockDb.roleProfiles.find((row) => row.id === input.hostStaffProfileIds[0])!;
    const expired = { ...host, id: "staff-expired", effectiveTo: "2026-11-28" };
    mockDb.roleProfiles.push(expired);
    for (const hostId of [foreign.id, expired.id]) {
      const hostStaffProfileIds = [...input.hostStaffProfileIds, hostId];
      const response = await post("", "host", { ...input, hostStaffProfileIds });
      await expectInvalid(response, "hostStaffProfileIds.1", input.title);
    }
    const past = await post("", "past", { ...input, scheduledStart: "2026-11-28T12:00:00Z" });
    await expectInvalid(past, "scheduledStart", input.title);
    const extra = await post("", "extra", { ...input, provider: input.title });
    await expectInvalid(extra, "body", input.title);
  });

  it("checks the AI switches, publishes for learners and replays by key", async () => {
    schedulingInput();
    const { summary, math, member, host } = riverside();
    const draft = draftSummary(summary);
    const index = mockDb.liveSummaries.indexOf(summary);
    mockDb.liveSummaries[index] = draft;
    const ai = mockDb.aiSettings.find((row) => row.tenantId === tenant)!;
    const path = `/${math.id}/summary`;
    const route = `${path}/publish`;
    expect((await post(route, null)).status).toBe(400);
    expect((await post(route, "publish", {})).status).toBe(422);
    for (const [enabled, moduleEnabled, blockedModules] of [
      [false, true, ai.blockedModules],
      [true, false, ai.blockedModules],
      [true, true, [...ai.blockedModules, "M36" as const]],
    ] as const) {
      ai.enabled = enabled;
      ai.modules["M36"] = moduleEnabled;
      ai.blockedModules = [...blockedModules];
      const response = await post(route, "publish");
      expect(response.status).toBe(409);
      expect(await response.json()).toMatchObject({ error: { code: "conflict" } });
      expect(mockDb.liveSummaries[index]).toEqual(draft);
    }
    ai.blockedModules = ai.blockedModules.filter((module) => module !== "M36");
    const published = await parse(await post(route, "publish"), LiveSummarySchema);
    expect(published).toEqual({
      ...draft,
      status: "published",
      publishedByStaffProfileId: host.profileId,
      publishedAt: now,
    });
    expect((await post(route, "new-key")).status).toBe(409);
    expect(await parse(await post(route, "publish"), LiveSummarySchema)).toEqual(published);
    signInAs(member.profileId, "learner");
    expect(await parse(await get(path), LiveSummarySchema)).toEqual(published);
  });
});
