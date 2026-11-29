import {
  LearningPathSchema,
  MasteryRecordSchema,
  TutorMessageSchema,
  TutorSessionSchema,
  TutorSettingsSchema,
  pageSchema,
  type CourseSpace,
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

const tutorInput = {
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
  const id = own.staffProfileIds.find((profile) => !other.staffProfileIds.includes(profile));
  return mockDb.roleProfiles.find((profile) => profile.tenantId === tenant && profile.id === id)!;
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
  const tutor = `/course-spaces/${miaSpace.id}/tutor`;
  const messages = `/tutor-sessions/${session.id}/messages`;
  const staffReads = [tutor, "/tutor-sessions", messages];
  const space = `courseSpaceId=${miaSpace.id}`;
  const learner = `learnerId=${path.learnerId}`;
  const filtered = [
    `/mastery?${learner}`,
    `/mastery?${space}`,
    `/learning-paths?${learner}`,
    tutor,
    `/tutor-sessions?${space}`,
    messages,
  ] as const;
  return {
    mastery,
    path,
    miaMastery,
    ellaMastery,
    settings,
    session,
    miaSpace,
    ellaSpace,
    staffReads,
    filtered,
  };
}

async function parse<T>(request: Promise<Response>, schema: Parser<T>): Promise<T> {
  const response = await request;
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
    const { mastery, path, miaMastery, settings, session, filtered } = riverside();
    const [byLearner, bySpace, paths, tutor, sessions, transcript] = filtered;
    expect(await parse(get(tutor), TutorSettingsSchema)).toEqual(settings);
    expect((await parse(get(paths), PathPage)).items).toEqual([path]);
    expect((await parse(get(sessions), SessionPage)).items).toEqual([session]);
    expect((await parse(get("/mastery"), MasteryPage)).items).toEqual(mastery);
    for (const route of [byLearner, bySpace]) {
      expect((await parse(get(route), MasteryPage)).items).toEqual([miaMastery]);
    }
    const messages = await parse(get(transcript), MessagePage);
    expect(messages.total).toBe(2);
    expect(messages.items[1]?.role).toBe("tutor");
  });

  it.each(["teacher", "learner"] as const)(
    "scopes a %s to permitted mastery and paths",
    async (role) => {
      const { path, miaMastery, ellaMastery, staffReads, miaSpace, ellaSpace, filtered } =
        riverside();
      const other = ellaMastery.learnerId;
      mockDb.learningPaths.push({
        ...path,
        id: "lpa-rv-ella",
        learnerId: other,
        courseSpaceId: ellaSpace.id,
      });
      if (role === "teacher") {
        signInAs(teacherOf(miaSpace, ellaSpace).personId, role);
      } else {
        const learner = mockDb.learners.find((row) => row.id === path.learnerId)!;
        signInAs(learner.personId, role);
        mockDb.roles
          .find((r) => r.id === roleId(tenant, role))!
          .permissions.push("m35.mastery.read");
        const own = mockDb.enrolments.find(
          (e) =>
            e.learnerId === learner.id &&
            e.classGroupId !== null &&
            miaSpace.classGroupIds.includes(e.classGroupId),
        )!;
        mockDb.enrolments.push({ ...own, id: "enr-classmate", learnerId: other });
      }
      const [byLearner, bySpace, paths] = filtered;
      for (const route of ["/mastery", bySpace, byLearner]) {
        expect((await parse(get(route), MasteryPage)).items).toEqual([miaMastery]);
      }
      for (const route of ["/learning-paths", paths]) {
        expect((await parse(get(route), PathPage)).items).toEqual([path]);
      }
      expect((await get(`/mastery?courseSpaceId=${ellaSpace.id}`)).status).toBe(404);
      for (const route of ["/mastery", "/learning-paths"]) {
        await expectError(await get(`${route}?learnerId=${other}`), 404, "not_found");
      }
      await expectError(await put(miaSpace.id), 403, "forbidden");
      for (const route of staffReads) {
        await expectError(await get(route), 403, "forbidden");
      }
    },
  );

  it("scopes transcripts to staff spaces and enforces transcript visibility", async () => {
    const { ellaMastery, session, miaSpace, ellaSpace } = riverside();
    const nbSession = mockDb.tutorSessions.find((row) => row.tenantId === TENANT.northbridge)!;
    const nbAdmin = mockDb.users.find(
      (row) =>
        row.tenantId === TENANT.northbridge && permissionsOf(row.id).has("m35.transcript.read"),
    )!;
    const flagged = get(`/tutor-sessions/${nbSession.id}/messages`, nbAdmin.id, TENANT.northbridge);
    expect((await parse(flagged, MessagePage)).total).toBe(4);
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
    const sessions = await parse(get("/tutor-sessions"), SessionPage);
    expect(sessions.items).toEqual([session]);
    expect((await get(`/tutor-sessions?courseSpaceId=${ellaSpace.id}`)).status).toBe(404);
    const ownMessages = await parse(get(`/tutor-sessions/${session.id}/messages`), MessagePage);
    expect(ownMessages.total).toBe(2);
    expect((await get(`/tutor-sessions/${ellaSession.id}/messages`)).status).toBe(404);
  });

  it("denies learners and guardians on every M35 endpoint", async () => {
    const { miaMastery, miaSpace, staffReads } = riverside();
    const learner = mockDb.learners.find((row) => row.id === miaMastery.learnerId)!;
    const routes = ["/mastery", "/learning-paths", ...staffReads];
    for (const role of ["learner", "guardian"] as const) {
      signInAs(learner.personId, role);
      await expectError(await put(miaSpace.id), 403, "forbidden");
      for (const route of routes) await expectError(await get(route), 403, "forbidden");
    }
  });

  it("returns 404 for foreign learner, course space and session IDs", async () => {
    for (const route of riverside().filtered) {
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
    const saved = await parse(put(id), TutorSettingsSchema);
    expect(saved).toMatchObject({ ...tutorInput, updatedByStaffProfileId: staff.id });
    expect(Date.parse(saved.updatedAt)).toBeGreaterThanOrEqual(before);
    expect(Date.parse(saved.updatedAt)).toBeLessThanOrEqual(Date.now());
    const change = put(id, { ...tutorInput, dailyMessageLimit: 25 }, "second-save");
    const updated = await parse(change, TutorSettingsSchema);
    expect(updated.dailyMessageLimit).toBe(25);
    expect(await parse(put(id), TutorSettingsSchema)).toEqual(saved);
    const path = `/course-spaces/${id}/tutor`;
    expect(await parse(get(path), TutorSettingsSchema)).toEqual(updated);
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
      expect((await parse(put(id), TutorSettingsSchema)).enabled).toBe(false);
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
