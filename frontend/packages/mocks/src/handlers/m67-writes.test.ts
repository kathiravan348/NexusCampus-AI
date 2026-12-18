import {
  GuidanceSessionSchema,
  JobMatchSchema,
  PlacementApplicationSchema,
  PlacementDriveSchema,
  PlacementOfferSchema,
  RecruiterSchema,
} from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import { TENANT, USER, roleId } from "../fixtures";
import { server } from "../node";

const tenantId = TENANT.northbridge;
const admin = () =>
  mockDb.roleAssignments.find(
    (r) => r.tenantId === tenantId && r.roleId === roleId(tenantId, "admin"),
  )!.userId;
const recruiterInput = {
  name: "Example recruiter",
  sector: "Technology",
  website: null,
  contactName: "Recruiting team",
  contactEmail: "team@example.com",
};
function write(
  path: string,
  body: unknown,
  method = "POST",
  user: string = admin(),
  key: string = crypto.randomUUID(),
  tenant: string = tenantId,
) {
  return fetch(`http://localhost/api/v1${path}`, {
    method,
    headers: {
      [MOCK_HEADER.tenant]: tenant,
      [MOCK_HEADER.user]: user,
      "Content-Type": "application/json",
      "Idempotency-Key": key,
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

describe("M67 manager writes", () => {
  it("creates and replays a recruiter, then opens and closes a drive", async () => {
    const count = mockDb.auditEvents.length;
    const key = crypto.randomUUID();
    const response = await write("/recruiters", recruiterInput, "POST", admin(), key);
    expect(response.status).toBe(201);
    const recruiter = RecruiterSchema.parse(await response.json());
    const replay = await write("/recruiters", recruiterInput, "POST", admin(), key);
    expect(await replay.json()).toEqual(recruiter);
    expect(mockDb.auditEvents.length).toBe(count + 1);
    const existing = mockDb.placementDrives.find((r) => r.tenantId === tenantId)!;
    const data = driveInput(existing, recruiter.id);
    const created = await write("/placement-drives", data);
    expect(created.status).toBe(201);
    const drive = PlacementDriveSchema.parse(await created.json());
    const path = `/placement-drives/${drive.id}`;
    for (const status of ["open", "closed", "completed"]) {
      expect((await write(path, { status }, "PATCH")).status).toBe(200);
    }
    expect((await write(path, { status: "open" }, "PATCH")).status).toBe(409);
    expect(
      (await write(`/recruiters/${recruiter.id}`, { status: "blocked" }, "PATCH")).status,
    ).toBe(200);
    expect((await write("/placement-drives", data)).status).toBe(409);
  });

  it("records human decisions and enforces rounds and offers", async () => {
    const application = mockDb.placementApplications.find((r) => r.tenantId === tenantId)!;
    application.status = "applied";
    application.currentRound = 0;
    const drive = mockDb.placementDrives.find((r) => r.id === application.driveId)!;
    const path = `/placement-applications/${application.id}/result`;
    expect((await write(path, { outcome: "shortlist" })).status).toBe(200);
    for (const round of drive.rounds) {
      expect(round).toBeTruthy();
      expect((await write(path, { outcome: "advance" })).status).toBe(200);
    }
    expect((await write(path, { outcome: "advance" })).status).toBe(409);
    const rejected = await write(path, { outcome: "not_selected" });
    expect(rejected.status).toBe(200);
    expect(
      PlacementApplicationSchema.parse(await rejected.json()).decidedByStaffProfileId,
    ).toBeTruthy();
    const other = mockDb.placementApplications.find(
      (r) => r.tenantId === tenantId && r.id !== application.id,
    )!;
    other.status = "shortlisted";
    expect(
      (await write(`/placement-applications/${other.id}/result`, { outcome: "selected" })).status,
    ).toBe(200);
    mockDb.placementOffers = mockDb.placementOffers.filter((r) => r.applicationId !== other.id);
    const data = {
      applicationId: other.id,
      role: "Engineer",
      ctcAnnual: 12345678,
      currency: "INR",
      joiningOn: null,
      offerLetterFileId: null,
    };
    expect(
      (await write("/placement-offers", { ...data, offerLetterFileId: "unknown" })).status,
    ).toBe(422);
    const response = await write("/placement-offers", data);
    expect(response.status).toBe(201);
    expect(PlacementOfferSchema.parse(await response.json()).status).toBe("offered");
    const duplicate = await write("/placement-offers", data);
    expect(duplicate.status).toBe(409);
    expect(await duplicate.text()).not.toContain("12345678");
    expect(JSON.stringify(mockDb.auditEvents.slice(-1))).not.toContain("12345678");
  });

  it("scopes guidance edits and records one match decision", async () => {
    const learner = mockDb.learners.find((r) => r.tenantId === tenantId)!;
    const created = await write("/guidance-sessions", {
      learnerId: learner.id,
      at: new Date().toISOString(),
      topic: "Career planning",
      notes: "Private guidance details",
      nextStep: null,
    });
    expect(created.status).toBe(201);
    const session = GuidanceSessionSchema.parse(await created.json());
    const path = `/guidance-sessions/${session.id}`;
    const key = crypto.randomUUID();
    expect((await write(path, { nextStep: "Follow up" }, "PATCH", admin(), key)).status).toBe(200);
    mockDb.guidanceSessions.find((r) => r.id === session.id)!.counsellorStaffProfileId =
      "other-staff";
    expect((await write(path, { notes: "Private guidance details" }, "PATCH")).status).toBe(404);
    expect((await write(path, { nextStep: "Follow up" }, "PATCH", admin(), key)).status).toBe(404);
    const match = mockDb.jobMatches.find((r) => r.tenantId === tenantId)!;
    Object.assign(match, { decision: "pending", decidedAt: null, decidedByStaffProfileId: null });
    const decisionPath = `/job-matches/${match.id}/decide`;
    const response = await write(decisionPath, { decision: "shown" });
    expect(response.status).toBe(200);
    expect(JobMatchSchema.parse(await response.json()).decidedByStaffProfileId).toBeTruthy();
    expect((await write(decisionPath, { decision: "dismissed" })).status).toBe(409);
    expect(JSON.stringify(mockDb.auditEvents.slice(-3))).not.toContain("Private guidance details");
  });

  it("denies writes for an unentitled tenant before validating the body", async () => {
    const tenant = TENANT.littleSteps;
    const user = mockDb.roleAssignments.find(
      (r) => r.tenantId === tenant && r.roleId === roleId(tenant, "admin"),
    )!.userId;
    expect((await write("/recruiters", {}, "POST", user, crypto.randomUUID(), tenant)).status).toBe(
      403,
    );
  });
  it.each([
    ["/recruiters", "POST"],
    ["/recruiters/id", "PATCH"],
    ["/placement-drives", "POST"],
    ["/placement-drives/id", "PATCH"],
    ["/placement-applications/id/result", "POST"],
    ["/placement-offers", "POST"],
    ["/placement-offers/id/revoke", "POST"],
    ["/guidance-sessions", "POST"],
    ["/guidance-sessions/id", "PATCH"],
    ["/job-matches/id/decide", "POST"],
  ])("denies teachers on %s", async (path, method) => {
    expect(
      (await write(path, {}, method, USER.rvTom, crypto.randomUUID(), TENANT.riverside)).status,
    ).toBe(403);
  });
});

function driveInput(drive: (typeof mockDb.placementDrives)[number], recruiterId: string) {
  return {
    recruiterId,
    title: drive.title,
    roles: drive.roles,
    mode: drive.mode,
    opensAt: drive.opensAt,
    closesAt: drive.closesAt,
    eligibility: drive.eligibility,
    rounds: drive.rounds,
    ctcMin: drive.ctcMin,
    ctcMax: drive.ctcMax,
    currency: drive.currency,
  };
}
