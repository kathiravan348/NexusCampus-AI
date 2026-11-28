import {
  LearningPathSchema,
  MasteryRecordSchema,
  TutorMessageSchema,
  TutorSessionSchema,
  TutorSettingsSchema,
  pageSchema,
  type CourseSpace,
  type TutorSettingsInput,
} from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { MOCK_HEADER, permissionsOf } from "../context";
import { mockDb, resetMockDb } from "../db";
import { TENANT, USER } from "../fixtures";
import { roleId, type SystemRoleKey } from "../fixtures/ids";
import { server } from "../node";
import type { Parser } from "./route";

const tenant = TENANT.riverside;
function get(path: string, userId: string = USER.rvHelen, tenantId: string = tenant) {
  return fetch(`http://localhost/api/v1${path}`, {
    headers: { [MOCK_HEADER.tenant]: tenantId, [MOCK_HEADER.user]: userId },
  });
}

const tutorInput: TutorSettingsInput = {
  enabled: false,
  mode: "socratic",
  audience: "teens",
  sourceContentIds: [],
  dailyMessageLimit: 20,
  transcriptsVisibleToStaff: false,
};

function put(id: string, input: unknown = tutorInput, key: string | null = "save-tutor") {
  return fetch(`http://localhost/api/v1/course-spaces/${id}/tutor`, {
    method: "PUT",
    headers: {
      [MOCK_HEADER.tenant]: tenant,
      [MOCK_HEADER.user]: USER.rvHelen,
      "Content-Type": "application/json",
      ...(key === null ? {} : { "Idempotency-Key": key }),
    },
    body: JSON.stringify(input),
  });
}

async function expectError(response: Response, status: number, code: string) {
  expect(response.status).toBe(status);
  const body: unknown = await response.json();
  expect(body).toMatchObject({ error: { code } });
  return body;
}

function signInAs(personId: string, role: SystemRoleKey) {
  const user = mockDb.users.find((row) => row.id === USER.rvHelen)!;
  user.personId = personId;
  const assignment = mockDb.roleAssignments.find((row) => row.userId === user.id)!;
  mockDb.roleAssignments = mockDb.roleAssignments.filter((row) => row.userId !== user.id);
  mockDb.roleAssignments.push({ ...assignment, roleId: roleId(tenant, role) });
}

function teacherOf(own: CourseSpace, other: CourseSpace) {
  return mockDb.roleProfiles.find(
    (row) =>
      row.tenantId === tenant &&
      row.kind === "staff" &&
      own.staffProfileIds.includes(row.id) &&
      !other.staffProfileIds.includes(row.id),
  )!;
}

function riverside() {
  const mastery = mockDb.masteryRecords.filter((row) => row.tenantId === tenant);
  const path = mockDb.learningPaths.find((row) => row.tenantId === tenant)!;
  const miaMastery = mastery.find((row) => row.learnerId === path.learnerId)!;
  const ellaMastery = mastery.find((row) => row.learnerId !== path.learnerId)!;
  const settings = mockDb.tutorSettings.find((row) => row.courseSpaceId === path.courseSpaceId)!;
  const session = mockDb.tutorSessions.find((row) => row.courseSpaceId === path.courseSpaceId)!;
  const miaSpace = mockDb.courseSpaces.find((row) => row.id === path.courseSpaceId)!;
  const ellaModule = mockDb.courseModules.find(
    (row) => row.tenantId === tenant && row.outcomeIds.includes(ellaMastery.outcomeId),
  )!;
  const ellaSpace = mockDb.courseSpaces.find((row) => row.id === ellaModule.courseSpaceId)!;
  return { mastery, path, miaMastery, ellaMastery, settings, session, miaSpace, ellaSpace };
}

async function parse<T>(response: Response, schema: Parser<T>): Promise<T> {
  expect(response.status).toBe(200);
  return schema.parse(await response.json());
}
const MasteryPage = pageSchema(MasteryRecordSchema);
const PathPage = pageSchema(LearningPathSchema);
const SessionPage = pageSchema(TutorSessionSchema);
const MessagePage = pageSchema(TutorMessageSchema);

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  server.resetHandlers();
  resetMockDb();
});
afterAll(() => server.close());

describe("M35 read handlers", () => {
  it("serves all M35 endpoints to an admin", async () => {
    const { mastery, path, miaMastery, settings, session, miaSpace } = riverside();
    const tutorPath = `/course-spaces/${miaSpace.id}/tutor`;
    const paths = await parse(await get(`/learning-paths?learnerId=${path.learnerId}`), PathPage);
    const sessionPath = `/tutor-sessions?courseSpaceId=${miaSpace.id}`;
    const sessions = await parse(await get(sessionPath), SessionPage);
    expect(await parse(await get(tutorPath), TutorSettingsSchema)).toEqual(settings);
    expect(paths.items).toEqual([path]);
    expect(sessions.items).toEqual([session]);
    expect((await parse(await get("/mastery"), MasteryPage)).items).toEqual(mastery);
    for (const query of [`learnerId=${miaMastery.learnerId}`, `courseSpaceId=${miaSpace.id}`]) {
      const filtered = await parse(await get(`/mastery?${query}`), MasteryPage);
      expect(filtered.items).toEqual([miaMastery]);
    }
    const messages = await parse(await get(`/tutor-sessions/${session.id}/messages`), MessagePage);
    expect(messages.total).toBe(2);
    expect(messages.items[1]?.role).toBe("tutor");
  });

  it("limits a teacher to own spaces and denies tutor settings and transcripts", async () => {
    const { path, miaMastery, ellaMastery, session, miaSpace, ellaSpace } = riverside();
    const staff = teacherOf(miaSpace, ellaSpace);
    mockDb.learningPaths.push({
      ...path,
      id: "lpa-rv-ella",
      learnerId: ellaMastery.learnerId,
      courseSpaceId: ellaSpace.id,
    });
    signInAs(staff.personId, "teacher");

    for (const route of ["/mastery", `/mastery?courseSpaceId=${miaSpace.id}`]) {
      expect((await parse(await get(route), MasteryPage)).items).toEqual([miaMastery]);
    }
    expect((await get(`/mastery?courseSpaceId=${ellaSpace.id}`)).status).toBe(404);
    expect((await get(`/mastery?learnerId=${ellaMastery.learnerId}`)).status).toBe(404);
    const paths = await parse(await get("/learning-paths"), PathPage);
    expect(paths.items).toEqual([path]);
    expect((await get(`/learning-paths?learnerId=${ellaMastery.learnerId}`)).status).toBe(404);
    await expectError(await put(miaSpace.id), 403, "forbidden");
    await expectError(await get(`/course-spaces/${miaSpace.id}/tutor`), 403, "forbidden");
    await expectError(await get("/tutor-sessions"), 403, "forbidden");
    await expectError(await get(`/tutor-sessions/${session.id}/messages`), 403, "forbidden");
  });

  it("scopes transcripts to staff spaces and enforces transcript visibility", async () => {
    const { ellaMastery, session, miaSpace, ellaSpace } = riverside();
    const nbSession = mockDb.tutorSessions.find((row) => row.tenantId === TENANT.northbridge)!;
    const nbAdmin = mockDb.users.find(
      (row) =>
        row.tenantId === TENANT.northbridge && permissionsOf(row.id).has("m35.transcript.read"),
    )!;
    const flaggedMessages = await parse(
      await get(`/tutor-sessions/${nbSession.id}/messages`, nbAdmin.id, TENANT.northbridge),
      MessagePage,
    );
    expect(flaggedMessages.total).toBe(4);
    session.transcriptsVisibleToStaff = false;
    await expectError(await get(`/tutor-sessions/${session.id}/messages`), 403, "forbidden");
    session.transcriptsVisibleToStaff = true;
    const ellaSession = {
      ...session,
      id: "tse-rv-ella",
      learnerId: ellaMastery.learnerId,
      courseSpaceId: ellaSpace.id,
    };
    mockDb.tutorSessions.push(ellaSession);
    signInAs(teacherOf(miaSpace, ellaSpace).personId, "teacher");
    const teacherRole = mockDb.roles.find((row) => row.id === roleId(tenant, "teacher"))!;
    teacherRole.permissions.push("m35.transcript.read");
    const sessions = await parse(await get("/tutor-sessions"), SessionPage);
    expect(sessions.items).toEqual([session]);
    expect((await get(`/tutor-sessions?courseSpaceId=${ellaSpace.id}`)).status).toBe(404);
    const ownMessages = await parse(
      await get(`/tutor-sessions/${session.id}/messages`),
      MessagePage,
    );
    expect(ownMessages.total).toBe(2);
    expect((await get(`/tutor-sessions/${ellaSession.id}/messages`)).status).toBe(404);
  });

  it("denies learners and guardians on every M35 endpoint", async () => {
    const { miaMastery, session, miaSpace } = riverside();
    const learner = mockDb.learners.find((row) => row.id === miaMastery.learnerId)!;
    const routes = [
      "/mastery",
      "/learning-paths",
      `/course-spaces/${miaSpace.id}/tutor`,
      "/tutor-sessions",
      `/tutor-sessions/${session.id}/messages`,
    ];
    for (const role of ["learner", "guardian"] as const) {
      signInAs(learner.personId, role);
      await expectError(await put(miaSpace.id), 403, "forbidden");
      for (const route of routes) await expectError(await get(route), 403, "forbidden");
    }
  });

  it("returns 404 for foreign learner, course space and session IDs", async () => {
    const { path, miaMastery, session, miaSpace } = riverside();
    for (const route of [
      `/mastery?learnerId=${miaMastery.learnerId}`,
      `/mastery?courseSpaceId=${miaSpace.id}`,
      `/learning-paths?learnerId=${path.learnerId}`,
      `/course-spaces/${miaSpace.id}/tutor`,
      `/tutor-sessions?courseSpaceId=${miaSpace.id}`,
      `/tutor-sessions/${session.id}/messages`,
    ]) {
      expect((await get(route, USER.lsPriya, TENANT.littleSteps)).status).toBe(404);
    }
  });

  it("requires M35 permissions and module entitlement", async () => {
    mockDb.roleAssignments = mockDb.roleAssignments.filter((row) => row.userId !== USER.rvHelen);
    await expectError(await get("/mastery"), 403, "forbidden");
    resetMockDb();
    mockDb.entitlements = mockDb.entitlements.filter(
      (row) => row.tenantId !== tenant || row.moduleId !== "M35",
    );
    await expectError(await get("/mastery"), 403, "module_disabled");
    await expectError(await put(riverside().miaSpace.id), 403, "module_disabled");
  });
});

describe("M35 tutor settings writes", () => {
  function manager() {
    const { settings, miaSpace } = riverside();
    const staff = mockDb.roleProfiles.find((row) => row.id === settings.updatedByStaffProfileId)!;
    mockDb.users.find((row) => row.id === USER.rvHelen)!.personId = staff.personId;
    return { settings, id: miaSpace.id, staff };
  }

  it("creates settings, updates them and replays without overwriting a later save", async () => {
    const { settings, id, staff } = manager();
    mockDb.tutorSettings.splice(mockDb.tutorSettings.indexOf(settings), 1);
    const before = Date.now();
    const saved = await parse(await put(id), TutorSettingsSchema);
    expect(saved).toMatchObject({ ...tutorInput, updatedByStaffProfileId: staff.id });
    expect(Date.parse(saved.updatedAt)).toBeGreaterThanOrEqual(before);
    expect(Date.parse(saved.updatedAt)).toBeLessThanOrEqual(Date.now());
    const updated = await parse(
      await put(id, { ...tutorInput, dailyMessageLimit: 25 }, "second-save"),
      TutorSettingsSchema,
    );
    expect(updated.dailyMessageLimit).toBe(25);
    expect(await parse(await put(id), TutorSettingsSchema)).toEqual(saved);
    const path = `/course-spaces/${id}/tutor`;
    expect(await parse(await get(path), TutorSettingsSchema)).toEqual(updated);
  });

  it("requires the key, a tenant-owned space and an active staff profile", async () => {
    const { id, staff } = manager();
    const foreign = mockDb.courseSpaces.find((row) => row.tenantId !== tenant)!;
    await expectError(await put(id, tutorInput, null), 400, "invalid_request");
    await expectError(await put(foreign.id), 404, "not_found");
    staff.effectiveTo = "2000-01-01";
    await expectError(await put(id), 403, "forbidden");
  });

  it.each(["tenant AI", "M35 AI", "blocked M35"] as const)(
    "rejects enabling with %s unavailable and allows disabling",
    async (gate) => {
      const { settings, id } = manager();
      const ai = mockDb.aiSettings.find((row) => row.tenantId === tenant)!;
      ai.enabled = gate !== "tenant AI";
      ai.modules["M35"] = gate !== "M35 AI";
      ai.blockedModules = ai.blockedModules.filter((module) => module !== "M35");
      if (gate === "blocked M35") ai.blockedModules.push("M35");
      await expectError(await put(id, { ...tutorInput, enabled: true }), 409, "conflict");
      expect(riverside().settings).toEqual(settings);
      expect((await parse(await put(id), TutorSettingsSchema)).enabled).toBe(false);
    },
  );

  it("rejects unpublished or foreign sources and reports only fixed field errors", async () => {
    const { id } = manager();
    const foreign = mockDb.contentItems.find((row) => row.tenantId !== tenant)!;
    foreign.status = "published";
    mockDb.contentItems.push(
      { ...foreign, id: "source-draft", tenantId: tenant, status: "draft" },
      { ...foreign, id: "source-archived", tenantId: tenant, status: "archived" },
    );
    const sourceContentIds = ["source-draft", "source-archived", foreign.id];
    const response = await put(id, { ...tutorInput, sourceContentIds });
    const details = sourceContentIds.map((_, index) => ({
      path: `sourceContentIds.${index}`,
      message: "Invalid tutor settings field",
    }));
    expect(await expectError(response, 422, "invalid_request")).toEqual({
      error: { code: "invalid_request", message: "The request is not valid.", details },
    });
    const malformed = await put(id, { ...tutorInput, dailyMessageLimit: "private text" });
    expect(await expectError(malformed, 422, "invalid_request")).toMatchObject({
      error: { details: [{ path: "dailyMessageLimit", message: "Invalid tutor settings field" }] },
    });
  });
});
