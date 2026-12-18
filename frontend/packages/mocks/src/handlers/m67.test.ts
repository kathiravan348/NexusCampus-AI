import {
  ApiErrorSchema,
  GuidanceSessionSchema,
  JobMatchSchema,
  PlacementApplicationSchema,
  PlacementDriveSchema,
  PlacementOfferSchema,
  RecruiterSchema,
  ResumeReviewSchema,
  pageSchema,
} from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { MOCK_HEADER, ofTenant } from "../context";
import { mockDb, resetMockDb } from "../db";
import { LEARNER, TENANT, USER, roleId } from "../fixtures";
import {
  PLACEMENT_APPLICATION,
  PLACEMENT_DRIVE,
  RECRUITER,
} from "../fixtures/ids-stage6-placement";
import { server } from "../node";
import type { Parser } from "./route";

const rv = TENANT.riverside;
const nb = TENANT.northbridge;
const RecruiterPage = pageSchema(RecruiterSchema);
const DrivePage = pageSchema(PlacementDriveSchema);
const ApplicationPage = pageSchema(PlacementApplicationSchema);
const OfferPage = pageSchema(PlacementOfferSchema);
const GuidancePage = pageSchema(GuidanceSessionSchema);
const ReviewPage = pageSchema(ResumeReviewSchema);
const MatchPage = pageSchema(JobMatchSchema);

const paths = [
  "/recruiters",
  "/placement-drives",
  "/placement-applications",
  "/placement-offers",
  "/guidance-sessions",
  "/resume-reviews",
  "/job-matches",
];

function adminUser(tenantId: string) {
  return mockDb.roleAssignments.find(
    (row) => row.tenantId === tenantId && row.roleId === roleId(tenantId, "admin"),
  )!.userId;
}

function learnerUser(id: string) {
  const learner = mockDb.learners.find((row) => row.id === id)!;
  return mockDb.users.find(
    (row) => row.tenantId === learner.tenantId && row.personId === learner.personId,
  )!.id;
}

function get(path: string, userId: string = adminUser(rv), tenantId: string = rv) {
  return fetch(`http://localhost/api/v1${path}`, {
    headers: { [MOCK_HEADER.tenant]: tenantId, [MOCK_HEADER.user]: userId },
  });
}

async function read<T>(response: Promise<Response>, schema: Parser<{ items: T[] }>) {
  const result = await response;
  expect(result.status, result.url).toBe(200);
  return schema.parse(await result.json()).items;
}

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  server.resetHandlers();
  resetMockDb();
});
afterAll(() => server.close());

describe("M67 read handlers", () => {
  it.each([rv, nb])("returns ordered tenant records for %s", async (tenant) => {
    const load = <T>(path: string, schema: Parser<{ items: T[] }>) =>
      read(get(path, adminUser(tenant), tenant), schema);
    const rows = <T extends { tenantId: string }>(items: readonly T[]) => ofTenant(items, tenant);
    mockDb.recruiters.reverse();
    mockDb.placementDrives.reverse();
    mockDb.guidanceSessions.reverse();
    for (const collection of [
      mockDb.placementApplications,
      mockDb.placementOffers,
      mockDb.jobMatches,
    ]) {
      const first = collection.find((row) => row.tenantId === tenant);
      if (first) first.createdAt = "2026-11-01T08:00:00Z";
    }
    const application = rows(mockDb.placementApplications)[0]!;
    application.updatedAt = "2026-11-16T09:00:00Z";
    expect(await load("/recruiters", RecruiterPage)).toEqual(
      rows(mockDb.recruiters).sort((a, b) => a.name.localeCompare(b.name)),
    );
    expect(await load("/placement-drives", DrivePage)).toEqual(
      rows(mockDb.placementDrives).sort((a, b) => b.opensAt.localeCompare(a.opensAt)),
    );
    expect(await load("/placement-applications", ApplicationPage)).toEqual(
      rows(mockDb.placementApplications).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    );
    expect(await load("/placement-offers", OfferPage)).toEqual(
      rows(mockDb.placementOffers).sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    );
    expect(await load("/guidance-sessions", GuidancePage)).toEqual(
      rows(mockDb.guidanceSessions).sort((a, b) => b.at.localeCompare(a.at)),
    );
    expect(await load("/resume-reviews", ReviewPage)).toEqual([]);
    expect(await load("/job-matches", MatchPage)).toEqual(
      rows(mockDb.jobMatches).sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    );
  });

  it("applies each filter", async () => {
    const load = <T>(path: string, schema: Parser<{ items: T[] }>) =>
      read(get(path, adminUser(nb), nb), schema);
    expect(await read(get("/recruiters?status=blocked"), RecruiterPage)).toHaveLength(1);
    expect(await load("/placement-drives?status=closed", DrivePage)).toHaveLength(1);
    expect(
      await load(`/placement-drives?recruiterId=${RECRUITER.nb.labs}`, DrivePage),
    ).toHaveLength(1);
    expect(await load("/placement-applications?status=withdrawn", ApplicationPage)).toHaveLength(1);
    expect(
      await load(`/placement-applications?driveId=${PLACEMENT_DRIVE.nb.research}`, ApplicationPage),
    ).toHaveLength(3);
    expect(await load("/placement-offers?status=offered", OfferPage)).toHaveLength(1);
    expect(
      await load(`/placement-offers?applicationId=${PLACEMENT_APPLICATION.nb.jordan}`, OfferPage),
    ).toHaveLength(1);
    expect(
      await load(`/guidance-sessions?learnerId=${LEARNER.nbJordan}`, GuidancePage),
    ).toHaveLength(1);
    expect(await load("/job-matches?decision=dismissed", MatchPage)).toHaveLength(1);
    expect(
      await load(`/job-matches?driveId=${PLACEMENT_DRIVE.nb.graduate}`, MatchPage),
    ).toHaveLength(1);
  });

  it("limits teachers to public records and sessions they ran", async () => {
    const user = mockDb.users.find((row) => row.id === USER.rvTom)!;
    const staff = mockDb.roleProfiles.find(
      (row) => row.tenantId === rv && row.kind === "staff" && row.personId === user.personId,
    )!;
    const session = mockDb.guidanceSessions.find((row) => row.tenantId === rv)!;
    session.counsellorStaffProfileId = staff.id;
    mockDb.guidanceSessions.push({
      ...session,
      id: "other-session",
      counsellorStaffProfileId: "other-staff",
    });
    const load = <T>(path: string, schema: Parser<{ items: T[] }>) =>
      read(get(path, user.id), schema);
    expect(await load("/recruiters", RecruiterPage)).toEqual(
      ofTenant(mockDb.recruiters, rv).filter((row) => row.status === "active"),
    );
    expect(await load("/placement-drives", DrivePage)).toEqual(
      ofTenant(mockDb.placementDrives, rv).filter((row) => row.status !== "draft"),
    );
    expect(await load("/placement-applications", ApplicationPage)).toEqual([]);
    expect(await load("/placement-offers", OfferPage)).toEqual([]);
    expect(await load("/resume-reviews", ReviewPage)).toEqual([]);
    expect(await load("/job-matches", MatchPage)).toEqual([]);
    expect(await load("/guidance-sessions", GuidancePage)).toEqual([session]);
    staff.effectiveTo = "2000-01-01";
    expect(await load("/guidance-sessions", GuidancePage)).toEqual([]);
  });

  it("limits learners to their own records and shown matches", async () => {
    const learnerId = LEARNER.nbJordan;
    const user = learnerUser(learnerId);
    const load = <T>(path: string, schema: Parser<{ items: T[] }>) =>
      read(get(path, user, nb), schema);
    const own = <T extends { learnerId: string; tenantId: string }>(rows: T[]) =>
      ofTenant(rows, nb).filter((row) => row.learnerId === learnerId);
    const shown = own(mockDb.jobMatches)[0]!;
    mockDb.jobMatches.push(
      {
        ...shown,
        id: "pending-match",
        decision: "pending",
        decidedAt: null,
        decidedByStaffProfileId: null,
      },
      { ...shown, id: "dismissed-match", decision: "dismissed" },
      { ...shown, id: "another-learner-match", learnerId: LEARNER.nbSofia },
    );
    const review = own(mockDb.resumeReviews)[0]!;
    mockDb.resumeReviews.push(
      { ...review, id: "unlinked-review", applicationId: null, createdAt: "2026-11-17T09:00:00Z" },
      {
        ...review,
        id: "other-review",
        learnerId: LEARNER.nbSofia,
        applicationId: PLACEMENT_APPLICATION.nb.sofia,
      },
    );
    expect(await load("/placement-applications", ApplicationPage)).toEqual(
      own(mockDb.placementApplications),
    );
    expect(await load("/placement-offers", OfferPage)).toEqual(
      mockDb.placementOffers.filter((row) => row.applicationId === PLACEMENT_APPLICATION.nb.jordan),
    );
    expect(await load("/guidance-sessions", GuidancePage)).toEqual(own(mockDb.guidanceSessions));
    expect(await load("/resume-reviews", ReviewPage)).toEqual(
      own(mockDb.resumeReviews).sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    );
    expect(
      await load(`/resume-reviews?applicationId=${PLACEMENT_APPLICATION.nb.jordan}`, ReviewPage),
    ).toEqual([review]);
    expect(await load("/job-matches", MatchPage)).toEqual([shown]);
    expect(await load("/job-matches?decision=pending", MatchPage)).toEqual([]);
    expect(await load("/job-matches?decision=dismissed", MatchPage)).toEqual([]);
  });

  it.each(paths)("denies guardians and unentitled tenants on %s", async (path) => {
    expect((await get(path, USER.rvGrace)).status).toBe(403);
    expect((await get(path, adminUser(TENANT.littleSteps), TENANT.littleSteps)).status).toBe(403);
  });

  it.each([
    ["/placement-drives", "recruiterId", RECRUITER.nb.labs],
    ["/placement-applications", "driveId", PLACEMENT_DRIVE.nb.graduate],
    ["/placement-offers", "applicationId", PLACEMENT_APPLICATION.nb.jordan],
    ["/guidance-sessions", "learnerId", LEARNER.nbJordan],
    ["/resume-reviews", "applicationId", PLACEMENT_APPLICATION.nb.jordan],
    ["/job-matches", "driveId", PLACEMENT_DRIVE.nb.graduate],
  ])("rejects foreign ids on %s", async (path, filter, value) => {
    expect((await get(`${path}?${filter}=${value}`)).status).toBe(404);
  });

  it.each([
    ["/recruiters", "status", "Private name"],
    ["/placement-drives", "status", "Private name"],
    ["/placement-drives", "recruiterId", ""],
    ["/placement-applications", "status", "Private reason"],
    ["/placement-applications", "driveId", ""],
    ["/placement-offers", "status", "Private reason"],
    ["/placement-offers", "applicationId", ""],
    ["/guidance-sessions", "learnerId", ""],
    ["/resume-reviews", "applicationId", ""],
    ["/job-matches", "driveId", ""],
    ["/job-matches", "decision", "Private reason"],
  ])("rejects invalid filters on %s", async (path, filter, value) => {
    const response = await get(`${path}?${filter}=${encodeURIComponent(value)}`);
    expect(response.status).toBe(400);
    const { error } = ApiErrorSchema.parse(await response.json());
    expect(error.details).toEqual([{ path: filter, message: "Invalid filter value" }]);
  });
});
