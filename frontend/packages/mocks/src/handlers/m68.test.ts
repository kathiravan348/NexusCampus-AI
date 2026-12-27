import {
  ApiErrorSchema,
  EmployerReviewSchema,
  InternshipSchema,
  LogbookEntrySchema,
  LogbookSummarySchema,
  pageSchema,
} from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { MOCK_HEADER, ofTenant } from "../context";
import { mockDb, resetMockDb } from "../db";
import { LEARNER, TENANT, roleId } from "../fixtures";
import { INTERNSHIP } from "../fixtures/ids-stage6-internships";
import { server } from "../node";
import type { Parser } from "./route";

const nb = TENANT.northbridge;
const sofia = INTERNSHIP.nb.sofia;
const InternshipPage = pageSchema(InternshipSchema);
const EntryPage = pageSchema(LogbookEntrySchema);
const ReviewPage = pageSchema(EmployerReviewSchema);
const SummaryPage = pageSchema(LogbookSummarySchema);
const paths = ["/internships", "/logbook-entries", "/employer-reviews", "/logbook-summaries"];
const childPaths = paths.slice(1);

function roleUser(role: "admin" | "teacher" | "guardian", tenantId: string = nb) {
  return mockDb.roleAssignments.find(
    (row) => row.tenantId === tenantId && row.roleId === roleId(tenantId, role),
  )!.userId;
}

function get(path: string, userId: string = roleUser("admin"), tenantId: string = nb) {
  return fetch(`http://localhost/api/v1${path}`, {
    headers: { [MOCK_HEADER.tenant]: tenantId, [MOCK_HEADER.user]: userId },
  });
}

async function read<T>(response: Promise<Response>, schema: Parser<{ items: T[] }>) {
  const result = await response;
  expect(result.status, result.url).toBe(200);
  return schema.parse(await result.json()).items;
}

function userForPerson(personId: string) {
  return mockDb.users.find((row) => row.tenantId === nb && row.personId === personId)!.id;
}

function asRole(userId: string, role: "teacher" | "learner" | "guardian") {
  const assignment = mockDb.roleAssignments.find(
    (row) => row.tenantId === nb && row.roleId === roleId(nb, role),
  )!;
  const user = mockDb.users.find((row) => row.id === userId)!;
  user.status = "active";
  mockDb.roleAssignments = mockDb.roleAssignments.filter((row) => row.userId !== userId);
  mockDb.roleAssignments.push({ ...assignment, id: "m68-test-assignment", userId });
  return userId;
}

function learnerUser(id: string) {
  return asRole(userForPerson(mockDb.learners.find((row) => row.id === id)!.personId), "learner");
}

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  server.resetHandlers();
  resetMockDb();
});
afterAll(() => server.close());

describe("M68 read handlers", () => {
  it("returns ordered tenant records and hides drafts from administrators", async () => {
    mockDb.internships.reverse();
    mockDb.logbookEntries.reverse();
    mockDb.employerReviews.reverse();
    mockDb.logbookSummaries.reverse();
    expect(await read(get("/internships"), InternshipPage)).toEqual(
      ofTenant(mockDb.internships, nb).sort((a, b) => b.startsOn.localeCompare(a.startsOn)),
    );
    expect(await read(get("/logbook-entries"), EntryPage)).toEqual(
      ofTenant(mockDb.logbookEntries, nb)
        .filter((row) => row.status !== "draft")
        .sort((a, b) => b.weekStarting.localeCompare(a.weekStarting)),
    );
    expect(await read(get("/employer-reviews"), ReviewPage)).toEqual(
      ofTenant(mockDb.employerReviews, nb).sort(
        (a, b) => Number(a.stage === "final") - Number(b.stage === "final"),
      ),
    );
    expect(await read(get("/logbook-summaries"), SummaryPage)).toEqual(
      ofTenant(mockDb.logbookSummaries, nb).sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    );
  });

  it("narrows each list with filters", async () => {
    expect(await read(get("/internships?status=active"), InternshipPage)).toHaveLength(1);
    expect(await read(get("/internships?kind=internship"), InternshipPage)).toHaveLength(2);
    const query = `?internshipId=${sofia}`;
    expect(await read(get(`/logbook-entries${query}`), EntryPage)).toHaveLength(2);
    expect(await read(get(`/logbook-entries${query}&status=submitted`), EntryPage)).toHaveLength(1);
    expect(await read(get("/logbook-entries?status=draft"), EntryPage)).toEqual([]);
    expect(await read(get(`/employer-reviews${query}`), ReviewPage)).toHaveLength(1);
    expect(await read(get(`/logbook-summaries${query}`), SummaryPage)).toHaveLength(1);
    expect(await read(get("/logbook-summaries?decision=accepted"), SummaryPage)).toHaveLength(1);
  });

  it("limits the mentor to their active assignments and excludes drafts", async () => {
    const internship = mockDb.internships.find((row) => row.id === sofia)!;
    const staff = mockDb.roleProfiles.find((row) => row.id === internship.mentorStaffProfileId)!;
    const user = asRole(userForPerson(staff.personId), "teacher");
    for (const row of mockDb.internships) {
      if (row.id !== sofia) row.mentorStaffProfileId = "other-mentor";
    }
    expect(await read(get("/internships", user), InternshipPage)).toEqual([internship]);
    expect(await read(get("/logbook-entries", user), EntryPage)).toEqual(
      mockDb.logbookEntries
        .filter((row) => row.internshipId === sofia && row.status !== "draft")
        .sort((a, b) => b.weekStarting.localeCompare(a.weekStarting)),
    );
    expect(await read(get("/employer-reviews", user), ReviewPage)).toEqual(
      mockDb.employerReviews.filter((row) => row.internshipId === sofia),
    );
    expect(await read(get("/logbook-summaries", user), SummaryPage)).toEqual(
      mockDb.logbookSummaries.filter((row) => row.internshipId === sofia),
    );
    for (const path of childPaths) {
      expect((await get(`${path}?internshipId=${INTERNSHIP.nb.aiden}`, user)).status).toBe(404);
    }
    staff.effectiveTo = "2000-01-01";
    expect(await read(get("/internships", user), InternshipPage)).toEqual([]);
  });

  it("returns empty lists and scoped 404s for a teacher without mentored internships", async () => {
    for (const row of mockDb.internships) row.mentorStaffProfileId = "other-mentor";
    const user = asRole(roleUser("teacher"), "teacher");
    for (const path of paths) {
      const response = await get(path, user);
      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({ items: [], total: 0 });
    }
    for (const path of childPaths) {
      expect((await get(`${path}?internshipId=${sofia}`, user)).status).toBe(404);
    }
  });

  it("allows only the learner's own records including drafts, with no AI summaries", async () => {
    const user = learnerUser(LEARNER.nbSofia);
    expect(await read(get("/internships", user), InternshipPage)).toEqual(
      mockDb.internships.filter((row) => row.id === sofia),
    );
    expect(await read(get("/logbook-entries", user), EntryPage)).toEqual(
      mockDb.logbookEntries
        .filter((row) => row.internshipId === sofia)
        .sort((a, b) => b.weekStarting.localeCompare(a.weekStarting)),
    );
    expect(await read(get("/employer-reviews", user), ReviewPage)).toEqual(
      mockDb.employerReviews.filter((row) => row.internshipId === sofia),
    );
    expect(await read(get("/logbook-summaries", user), SummaryPage)).toEqual([]);
    expect(await read(get(`/logbook-summaries?internshipId=${sofia}`, user), SummaryPage)).toEqual(
      [],
    );
    for (const path of childPaths) {
      expect((await get(`${path}?internshipId=${INTERNSHIP.nb.aiden}`, user)).status).toBe(404);
    }
  });

  it("denies guardians and non-entitled tenants on every path", async () => {
    const guardianUser = asRole(roleUser("guardian"), "guardian");
    for (const path of paths) {
      const guardian = await get(path, guardianUser);
      expect(guardian.status).toBe(403);
      expect(ApiErrorSchema.parse(await guardian.json()).error.code).toBe("forbidden");
      for (const tenant of [TENANT.riverside, TENANT.littleSteps]) {
        const response = await get(path, roleUser("admin", tenant), tenant);
        expect(response.status).toBe(403);
        expect(ApiErrorSchema.parse(await response.json()).error.code).toBe("module_disabled");
      }
    }
  });

  it("sums approved and submitted hours for the manager, own mentor and own learner", async () => {
    const weeks = mockDb.logbookEntries.filter((row) => row.internshipId === sofia);
    const statuses = ["approved", "submitted", "returned"] as const;
    weeks.forEach((row, index) => {
      row.status = statuses[index]!;
      row.hours = [30.5, 8.25, 40][index]!;
    });
    mockDb.logbookEntries.push({ ...weeks[0]!, id: "draft-week", status: "draft", hours: 20 });
    const path = `/internships/${sofia}/hours`;
    const internship = mockDb.internships.find((row) => row.id === sofia)!;
    const admin = roleUser("admin");
    const mentor = roleUser("teacher");
    const mentorPerson = mockDb.users.find((row) => row.id === mentor)!.personId;
    internship.mentorStaffProfileId = mockDb.roleProfiles.find(
      (row) => row.tenantId === nb && row.personId === mentorPerson && row.kind === "staff",
    )!.id;
    const totals = {
      internshipId: sofia,
      requiredHours: internship.requiredHours,
      approvedHours: 30.5,
      submittedHours: 8.25,
    };
    for (const user of [admin, mentor, learnerUser(LEARNER.nbSofia)]) {
      const response = await get(path, user);
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual(totals);
    }
    expect((await get(path, learnerUser(LEARNER.nbJordan))).status).toBe(404);
    expect((await get("/internships/unknown/hours", admin)).status).toBe(404);
    mockDb.internships.push({ ...internship, id: "foreign", tenantId: TENANT.riverside });
    expect((await get("/internships/foreign/hours", admin)).status).toBe(404);
    mockDb.logbookEntries = [];
    expect(await (await get(path, admin)).json()).toMatchObject({
      approvedHours: 0,
      submittedHours: 0,
    });
  });

  it("never reads foreign tenant records, even with the same internship id", async () => {
    const tenantId = TENANT.riverside;
    mockDb.internships.push({ ...mockDb.internships[0]!, id: "foreign-internship", tenantId });
    mockDb.logbookEntries.push({ ...mockDb.logbookEntries[0]!, id: "foreign-entry", tenantId });
    mockDb.employerReviews.push({ ...mockDb.employerReviews[0]!, id: "foreign-review", tenantId });
    mockDb.logbookSummaries.push({
      ...mockDb.logbookSummaries[0]!,
      id: "foreign-summary",
      tenantId,
    });
    for (const path of childPaths) {
      expect((await get(`${path}?internshipId=foreign-internship`)).status).toBe(404);
      const response = await get(`${path}?internshipId=${sofia}`);
      expect(response.status).toBe(200);
      expect(JSON.stringify(await response.json())).not.toContain("foreign-");
    }
    expect(await read(get("/internships"), InternshipPage)).toHaveLength(4);
  });

  it.each([
    ["/internships", "status", "Private task"],
    ["/internships", "kind", "Private host"],
    ["/logbook-entries", "status", "Private comment"],
    ["/logbook-entries", "internshipId", ""],
    ["/employer-reviews", "internshipId", ""],
    ["/logbook-summaries", "internshipId", ""],
    ["/logbook-summaries", "decision", "Private summary"],
  ])("rejects invalid %s filters without echoing values", async (path, filter, value) => {
    const response = await get(`${path}?${filter}=${encodeURIComponent(value)}`);
    expect(response.status).toBe(400);
    const { error } = ApiErrorSchema.parse(await response.json());
    expect(error.code).toBe("invalid_request");
    expect(error.details).toEqual([{ path: filter, message: "Invalid filter value" }]);
  });
});
