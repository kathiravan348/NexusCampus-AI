import {
  PlacementApplicationSchema,
  PlacementOfferSchema,
  ResumeReviewSchema,
} from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import { LEARNER, TENANT, roleId } from "../fixtures";
import { sha256Hex } from "./m67-file-store";
import { server } from "../node";

const tenantId = TENANT.northbridge;
const learnerId = LEARNER.nbJordan;
function learnerUser() {
  const learner = mockDb.learners.find((r) => r.id === learnerId)!;
  return mockDb.users.find((r) => r.tenantId === tenantId && r.personId === learner.personId)!.id;
}
function adminUser() {
  return mockDb.roleAssignments.find(
    (r) => r.tenantId === tenantId && r.roleId === roleId(tenantId, "admin"),
  )!.userId;
}
function post(
  path: string,
  body: unknown,
  user: string = learnerUser(),
  key: string = crypto.randomUUID(),
) {
  return fetch(`http://localhost/api/v1${path}`, {
    method: "POST",
    headers: {
      [MOCK_HEADER.tenant]: tenantId,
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

describe("M67 learner writes", () => {
  it("applies once to an open drive, withdraws and rejects other scopes", async () => {
    const drive = mockDb.placementDrives.find((r) => r.tenantId === tenantId)!;
    Object.assign(drive, {
      status: "open",
      opensAt: "2000-01-01T00:00:00Z",
      closesAt: "2099-01-01T00:00:00Z",
    });
    mockDb.placementApplications = mockDb.placementApplications.filter(
      (r) => r.driveId !== drive.id || r.learnerId !== learnerId,
    );
    const bytes = new TextEncoder().encode("%PDF-demo");
    const upload = await post("/placement-files/uploads", {
      kind: "resume",
      applicationId: null,
      contentType: "application/pdf",
      sizeBytes: bytes.length,
      sha256: await sha256Hex(bytes),
    });
    expect(upload.status).toBe(201);
    const { fileId, upload: form } = await upload.json();
    const body = { driveId: drive.id, resumeFileId: fileId };
    expect((await post("/placement-applications", body)).status).toBe(422);
    const data = new FormData();
    data.append("file", new Blob([bytes], { type: "application/pdf" }));
    expect((await fetch(form.url, { method: "POST", body: data })).status).toBe(204);
    expect((await post(`/placement-files/${fileId}/complete`, {})).status).toBe(200);
    const enrolment = mockDb.enrolments.find(
      (r) => r.learnerId === learnerId && r.status === "active",
    )!;
    const { programId, effectiveTo } = enrolment;
    const refused = async () => {
      const rows = [mockDb.placementApplications.length, mockDb.auditEvents.length];
      const response = await post("/placement-applications", body);
      expect(response.status).toBe(422);
      expect(JSON.stringify(await response.json())).toContain("driveId");
      expect([mockDb.placementApplications.length, mockDb.auditEvents.length]).toEqual(rows);
    };
    drive.eligibility.programmeIds = ["programme-other"];
    await refused();
    drive.eligibility.programmeIds = [programId];
    enrolment.effectiveTo = "2026-01-01";
    await refused();
    Object.assign(enrolment, { effectiveTo, status: "withdrawn" });
    await refused();
    drive.eligibility.programmeIds = [];
    const open = await post("/placement-applications", body);
    expect(open.status).toBe(201);
    const { id: openId } = await open.json();
    expect((await post(`/placement-applications/${openId}/withdraw`, {})).status).toBe(200);
    enrolment.status = "active";
    drive.eligibility.programmeIds = [programId];
    const key = crypto.randomUUID();
    const before = mockDb.auditEvents.length;
    const [first, second] = await Promise.all([
      post("/placement-applications", body, learnerUser(), key),
      post("/placement-applications", body, learnerUser(), key),
    ]);
    expect(first.status).toBe(201);
    const application = PlacementApplicationSchema.parse(await first.json());
    expect(await second.json()).toEqual(application);
    expect(application.learnerId).toBe(learnerId);
    expect(mockDb.auditEvents.length).toBe(before + 1);
    expect((await post("/placement-applications", body)).status).toBe(409);
    expect((await post(`/placement-applications/${application.id}/withdraw`, {})).status).toBe(200);
    drive.status = "closed";
    expect((await post("/placement-applications", body)).status).toBe(409);
    const other = mockDb.placementApplications.find(
      (r) => r.tenantId === tenantId && r.learnerId !== learnerId,
    )!;
    const forbidden = await post(`/placement-applications/${other.id}/withdraw`, {});
    expect(forbidden.status).toBe(404);
    expect(await forbidden.text()).not.toContain(other.learnerId);
    const audit = JSON.stringify(mockDb.auditEvents.slice(before));
    expect(audit).not.toContain("private-resume.pdf");
    expect(audit).not.toContain(learnerId);
    mockDb.placementApplications.find((r) => r.id === application.id)!.learnerId = other.learnerId;
    expect((await post("/placement-applications", body, learnerUser(), key)).status).toBe(404);
  });

  it("accepts an owned offer and cannot revoke it afterwards", async () => {
    const app = mockDb.placementApplications.find(
      (r) => r.tenantId === tenantId && r.learnerId === learnerId,
    )!;
    app.status = "selected";
    mockDb.placementOffers = mockDb.placementOffers.filter((r) => r.applicationId !== app.id);
    const made = await post(
      "/placement-offers",
      {
        applicationId: app.id,
        role: "Engineer",
        ctcAnnual: 12345678,
        currency: "INR",
        joiningOn: null,
        offerLetterFileId: null,
      },
      adminUser(),
    );
    expect(made.status).toBe(201);
    const offer = PlacementOfferSchema.parse(await made.json());
    const accepted = await post(`/placement-offers/${offer.id}/respond`, { response: "accepted" });
    expect(accepted.status).toBe(200);
    expect(PlacementOfferSchema.parse(await accepted.json()).respondedAt).toBeTruthy();
    expect((await post(`/placement-offers/${offer.id}/revoke`, {}, adminUser())).status).toBe(409);
  });

  it("limits generic résumé reviews per tenant date and rejects private input", async () => {
    mockDb.resumeReviews = [];
    for (let i = 0; i < 3; i++) {
      const response = await post("/resume-reviews", { applicationId: null });
      expect(response.status).toBe(201);
      expect(ResumeReviewSchema.parse(await response.json()).aiGenerated).toBe(true);
    }
    expect((await post("/resume-reviews", { applicationId: null })).status).toBe(409);
    const invalid = await post("/resume-reviews", {
      applicationId: null,
      "private-resume.pdf": "secret",
    });
    expect(invalid.status).toBe(422);
    expect(await invalid.text()).not.toContain("private-resume.pdf");
  });
});
