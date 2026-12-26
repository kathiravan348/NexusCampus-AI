import { ApiErrorSchema, type TripConsent } from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, expect, it } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import { TENANT, USER } from "../fixtures";
import { server } from "../node";

const tenant = TENANT.riverside;
function post(
  path: string,
  body?: unknown,
  user: string = USER.rvHelen,
  key = crypto.randomUUID(),
) {
  return fetch(`http://localhost/api/v1${path}`, {
    method: "POST",
    headers: {
      [MOCK_HEADER.tenant]: tenant,
      [MOCK_HEADER.user]: user,
      "Content-Type": "application/json",
      "Idempotency-Key": key,
    },
    body: JSON.stringify(body),
  });
}
function consentOfAll(tripId: string, tripVersion: number): TripConsent[] {
  const trip = mockDb.trips.find((t) => t.id === tripId)!;
  return trip.learnerIds.flatMap((learnerId) => {
    const { personId } = mockDb.learners.find((l) => l.id === learnerId)!;
    const minor = mockDb.people.find((p) => p.id === personId)!.isMinor;
    const signers = minor
      ? mockDb.guardianRelationships
          .filter((r) => r.learnerPersonId === personId)
          .map((r) => r.guardianPersonId)
      : [personId];
    return signers.map((guardianPersonId) => ({
      id: `consent-${learnerId}-${guardianPersonId}`,
      tenantId: tenant,
      tripId,
      tripVersion,
      learnerId,
      guardianPersonId,
      decision: "given" as const,
      medicalNoteShared: false,
      at: new Date().toISOString(),
      signatureMethod: "portal_click" as const,
      paperFileId: null,
    }));
  });
}
beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  server.resetHandlers();
  resetMockDb();
});
afterAll(() => server.close());

it("creates a trip and requires human risk approval before opening consent", async () => {
  const original = mockDb.trips.find((t) => t.tenantId === tenant)!;
  const plan = mockDb.tripVersions.find((v) => v.tripId === original.id)!;
  const body = {
    trip: {
      campusId: original.campusId,
      title: "New trip",
      leaderStaffProfileId: original.leaderStaffProfileId,
      staffStaffProfileIds: original.staffStaffProfileIds,
      learnerIds: original.learnerIds,
    },
    version: {
      departsAt: plan.departsAt,
      returnsAt: plan.returnsAt,
      destination: plan.destination,
      itinerary: plan.itinerary,
      costPerLearner: plan.costPerLearner,
      currency: plan.currency,
      changeSummary: null,
    },
  };
  const key = crypto.randomUUID();
  const response = await post("/trips", body, USER.rvHelen, key);
  expect(response.status).toBe(201);
  const trip = mockDb.trips.at(-1)!;
  expect(trip.status).toBe("planning");
  const count = mockDb.trips.length;
  expect((await post("/trips", body, USER.rvHelen, key)).status).toBe(200);
  expect(mockDb.trips).toHaveLength(count);
  const path = `/trips/${trip.id}/status`;
  expect((await post(path, { action: "open_consent" })).status).toBe(409);
  const hazards = [
    { hazard: "Road crossing", likelihood: 2, severity: 3, controls: "Use crossing" },
  ];
  expect((await post("/risk-assessments", { tripId: trip.id, hazards })).status).toBe(201);
  const risk = mockDb.riskAssessments.at(-1)!;
  expect((await post(`/risk-assessments/${risk.id}/approve`)).status).toBe(200);
  expect((await post(path, { action: "open_consent" })).status).toBe(200);
  const refused = await post(path, { action: "confirm" });
  expect(refused.status).toBe(409);
  const { error } = ApiErrorSchema.parse(await refused.json());
  expect(error.details?.map((d) => d.path)).toContain("consent");
  mockDb.tripVersions.at(-1)!.overnight = false;
  mockDb.tripConsents.push(...consentOfAll(trip.id, 1));
  expect((await post(path, { action: "confirm" })).status).toBe(200);
  expect(
    (await post(`/trips/${trip.id}/versions`, { ...body.version, changeSummary: "Updated plan" }))
      .status,
  ).toBe(201);
  expect(mockDb.trips.at(-1)?.status).toBe("open_for_consent");
  expect((await post("/trips", body, USER.rvGrace)).status).toBe(403);
});

it("accepts a risk draft without approving the assessment", async () => {
  const draft = mockDb.tripAiDrafts.find((d) => d.tenantId === tenant)!;
  draft.decision = "pending";
  draft.decidedAt = null;
  draft.decidedByStaffProfileId = null;
  const path = `/trip-ai-drafts/${draft.id}/decide`;
  expect((await post(path, { decision: "accepted" })).status).toBe(200);
  expect(mockDb.riskAssessments.at(-1)).toMatchObject({ aiDraftId: draft.id, approvedAt: null });
  expect((await post(path, { decision: "accepted" })).status).toBe(409);
});
