import {
  ApplicantSchema,
  CvScreeningSuggestionSchema,
  InterviewSchema,
  JobPostSchema,
  OfferSchema,
  OnboardingTaskSchema,
  PositionSchema,
  StaffEmploymentSchema,
  pageSchema,
} from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import { APPLICANT, JOB_POST, STAFF_EMPLOYMENT, TENANT, USER } from "../fixtures";
import { server } from "../node";
import type { Parser } from "./route";

const rv = TENANT.riverside;
const ls = TENANT.littleSteps;

const STAFF_ROUTES = [
  "/positions",
  "/staff-employments",
  `/staff-employments/${STAFF_EMPLOYMENT.rvHelen}`,
  "/onboarding-tasks",
] as const;

const RECRUITMENT_ROUTES = [
  "/job-posts",
  `/job-posts/${JOB_POST.rvTeacher}`,
  "/applicants",
  `/applicants/${APPLICANT.rvHannah}`,
  "/interviews",
  "/offers",
  "/cv-screening-suggestions",
] as const;

const ALL_ROUTES = [...STAFF_ROUTES, ...RECRUITMENT_ROUTES] as const;

function get(path: string, userId: string = USER.rvHelen, tenantId: string = rv) {
  return fetch(`http://localhost/api/v1${path}`, {
    headers: { [MOCK_HEADER.tenant]: tenantId, [MOCK_HEADER.user]: userId },
  });
}

async function parse<T>(response: Response, schema: Parser<T>): Promise<T> {
  expect(response.status).toBe(200);
  return schema.parse(await response.json());
}

it("filters by profile place before counting and hides direct and filtered staff references", async () => {
  const id = STAFF_EMPLOYMENT.rvHelen;
  const profileId = mockDb.staffEmployments.find((r) => r.id === id)!.staffProfileId;
  const campus = mockDb.campuses.find((r) => r.tenantId === rv)!.id;
  mockDb.roleAssignments = mockDb.roleAssignments.map((r) =>
    r.userId === USER.rvHelen ? { ...r, scope: { kind: "campus", targetId: campus } } : r,
  );
  mockDb.roleProfiles = mockDb.roleProfiles.map((r) =>
    r.tenantId === rv ? { ...r, campusId: null } : r,
  );
  mockDb.positions = mockDb.positions.map((r) =>
    r.tenantId === rv ? { ...r, campusId: null } : r,
  );
  for (const path of ["/positions", "/staff-employments", "/onboarding-tasks"]) {
    expect((await (await get(path + "?pageSize=1")).json()).total).toBe(0);
  }
  expect((await get("/staff-employments/" + id)).status).toBe(404);
  expect((await get("/onboarding-tasks?staffEmploymentId=" + id)).status).toBe(404);
  mockDb.roleProfiles = mockDb.roleProfiles.map((r) =>
    r.id === profileId ? { ...r, campusId: campus } : r,
  );
  expect((await get("/staff-employments/" + id)).status).toBe(200);
  expect((await get("/onboarding-tasks?staffEmploymentId=" + id)).status).toBe(200);
});

function assertSafeBody(value: unknown, key = ""): void {
  if (value === null || value === undefined) return;
  if (typeof value === "string") {
    if (/bank|tax/i.test(key)) expect(value).toMatch(/^\d{4}$/);
    const emails = value.match(/[^\s@]+@[^\s@]+\.[^\s@]+/g) ?? [];
    for (const email of emails) {
      expect(email).toMatch(/@(?:[^@\s]+\.)?example\.(?:com|edu)$/i);
    }
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) assertSafeBody(item, key);
    return;
  }
  if (typeof value === "object") {
    for (const [k, v] of Object.entries(value)) assertSafeBody(v, k);
  }
}

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  server.resetHandlers();
  resetMockDb();
});
afterAll(() => server.close());

describe("M47 read handlers", () => {
  it("serves all M47 endpoints and filters to admin with contract-valid rows", async () => {
    const positions = await parse(await get("/positions"), pageSchema(PositionSchema));
    expect(positions.items).toEqual(mockDb.positions.filter((r) => r.tenantId === rv));

    const employments = await parse(
      await get("/staff-employments"),
      pageSchema(StaffEmploymentSchema),
    );
    expect(employments.items).toEqual(mockDb.staffEmployments.filter((r) => r.tenantId === rv));

    const oneEmployment = await parse(
      await get(`/staff-employments/${STAFF_EMPLOYMENT.rvTom}`),
      StaffEmploymentSchema,
    );
    expect(oneEmployment.id).toBe(STAFF_EMPLOYMENT.rvTom);

    const lsTasks = await parse(
      await get(
        `/onboarding-tasks?staffEmploymentId=${STAFF_EMPLOYMENT.lsArjun}`,
        USER.lsPriya,
        ls,
      ),
      pageSchema(OnboardingTaskSchema),
    );
    expect(lsTasks.items).toEqual(
      mockDb.onboardingTasks.filter(
        (r) => r.tenantId === ls && r.staffEmploymentId === STAFF_EMPLOYMENT.lsArjun,
      ),
    );
    expect(lsTasks.items.length).toBeGreaterThan(0);

    const jobPosts = await parse(await get("/job-posts"), pageSchema(JobPostSchema));
    expect(jobPosts.items).toEqual(mockDb.jobPosts.filter((r) => r.tenantId === rv));

    const oneJobPost = await parse(await get(`/job-posts/${JOB_POST.rvTeacher}`), JobPostSchema);
    expect(oneJobPost.id).toBe(JOB_POST.rvTeacher);

    const applicants = await parse(
      await get(`/applicants?jobPostId=${JOB_POST.rvTeacher}`),
      pageSchema(ApplicantSchema),
    );
    expect(applicants.items).toEqual(
      mockDb.applicants.filter((r) => r.tenantId === rv && r.jobPostId === JOB_POST.rvTeacher),
    );

    const oneApplicant = await parse(
      await get(`/applicants/${APPLICANT.rvHannah}`),
      ApplicantSchema,
    );
    expect(oneApplicant.id).toBe(APPLICANT.rvHannah);

    const interviews = await parse(
      await get(`/interviews?applicantId=${APPLICANT.rvDavid}`),
      pageSchema(InterviewSchema),
    );
    expect(interviews.items).toEqual(
      mockDb.interviews.filter((r) => r.tenantId === rv && r.applicantId === APPLICANT.rvDavid),
    );

    const offers = await parse(
      await get(`/offers?applicantId=${APPLICANT.rvDavid}`),
      pageSchema(OfferSchema),
    );
    expect(offers.items).toEqual(
      mockDb.offers.filter((r) => r.tenantId === rv && r.applicantId === APPLICANT.rvDavid),
    );

    const screening = await parse(
      await get(`/cv-screening-suggestions?applicantId=${APPLICANT.rvSamir}`),
      pageSchema(CvScreeningSuggestionSchema),
    );
    expect(screening.items).toEqual(
      mockDb.cvScreeningSuggestions.filter(
        (r) => r.tenantId === rv && r.applicantId === APPLICANT.rvSamir,
      ),
    );
  });

  it("returns 404 without leaking personal data for cross-tenant ids and filters", async () => {
    const crossTenantRoutes = [
      `/staff-employments/${STAFF_EMPLOYMENT.nbRobert}`,
      `/onboarding-tasks?staffEmploymentId=${STAFF_EMPLOYMENT.lsArjun}`,
      `/job-posts/${JOB_POST.nbLecturer}`,
      `/applicants?jobPostId=${JOB_POST.nbLecturer}`,
      `/applicants/${APPLICANT.nbMaya}`,
      `/interviews?applicantId=${APPLICANT.nbMaya}`,
      `/offers?applicantId=${APPLICANT.nbMaya}`,
      `/cv-screening-suggestions?applicantId=${APPLICANT.nbMaya}`,
    ];
    for (const route of crossTenantRoutes) {
      const res = await get(route);
      expect(res.status).toBe(404);
      const body = await res.json();
      expect(body).toMatchObject({ error: { code: "not_found" } });
      const text = JSON.stringify(body);
      expect(text).not.toContain("@");
      expect(text).not.toMatch(/Maya|Robert|Arjun/i);
    }
  });

  it("denies teacher, guardian and learner on every M47 endpoint", async () => {
    for (const userId of [USER.rvTom, USER.rvGrace, USER.rvOliver]) {
      for (const route of ALL_ROUTES) {
        const res = await get(route, userId);
        expect(res.status).toBe(403);
        const body = await res.json();
        expect(body).toMatchObject({ error: { code: "forbidden" } });
        expect(JSON.stringify(body)).not.toContain("@");
      }
    }
  });

  it("enforces separate m47.staff.read and m47.recruitment.read grants", async () => {
    const adminRoles = mockDb.roles.filter((r) => r.tenantId === rv);
    for (const role of adminRoles) {
      role.permissions = role.permissions.filter((p) => p !== "m47.recruitment.read");
    }
    for (const route of STAFF_ROUTES) expect((await get(route)).status).toBe(200);
    for (const route of RECRUITMENT_ROUTES) expect((await get(route)).status).toBe(403);

    resetMockDb();
    for (const role of mockDb.roles.filter((r) => r.tenantId === rv)) {
      role.permissions = role.permissions.filter((p) => p !== "m47.staff.read");
    }
    for (const route of STAFF_ROUTES) expect((await get(route)).status).toBe(403);
    for (const route of RECRUITMENT_ROUTES) expect((await get(route)).status).toBe(200);
  });

  it("returns 403 module_disabled when M47 is not entitled", async () => {
    mockDb.entitlements = mockDb.entitlements.filter(
      (row) => !(row.tenantId === rv && row.moduleId === "M47"),
    );
    for (const route of ALL_ROUTES) {
      const res = await get(route);
      expect(res.status).toBe(403);
      expect(await res.json()).toMatchObject({ error: { code: "module_disabled" } });
    }
  });

  it("never returns full bank/tax numbers or non-example emails across demo tenants", async () => {
    const admins: readonly [string, string][] = [
      [TENANT.littleSteps, USER.lsPriya],
      [TENANT.riverside, USER.rvHelen],
      [TENANT.northbridge, USER.nbRobert],
      [TENANT.apex, USER.axKarthik],
      [TENANT.harmony, USER.hmWeiLing],
    ];
    const listRoutes = [
      "/positions",
      "/staff-employments",
      "/onboarding-tasks",
      "/job-posts",
      "/applicants",
      "/interviews",
      "/offers",
      "/cv-screening-suggestions",
    ];
    for (const [tenantId, userId] of admins) {
      for (const route of listRoutes) {
        const res = await get(route, userId, tenantId);
        expect(res.status).toBe(200);
        assertSafeBody(await res.json());
      }
    }
  });
});
