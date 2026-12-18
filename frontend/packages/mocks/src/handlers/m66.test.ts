import {
  ApiErrorSchema,
  RiskAssessmentSchema,
  TripAiDraftSchema,
  TripConsentSchema,
  TripPaymentSchema,
  TripRollCallSchema,
  TripSchema,
  TripVersionSchema,
  pageSchema,
} from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { MOCK_HEADER, ofTenant } from "../context";
import { mockDb, resetMockDb } from "../db";
import { LEARNER, TENANT, USER, roleId } from "../fixtures";
import { TRIP } from "../fixtures/ids-stage6-trips";
import { server } from "../node";
import type { Parser } from "./route";

const rv = TENANT.riverside;
const museum = TRIP.rv.museum;
const TripPage = pageSchema(TripSchema);
const VersionPage = pageSchema(TripVersionSchema);
const RiskPage = pageSchema(RiskAssessmentSchema);
const ConsentPage = pageSchema(TripConsentSchema);
const PaymentPage = pageSchema(TripPaymentSchema);
const RollPage = pageSchema(TripRollCallSchema);
const DraftPage = pageSchema(TripAiDraftSchema);

function get(path: string, userId: string = USER.rvHelen, tenantId: string = rv) {
  return fetch(`http://localhost/api/v1${path}`, {
    headers: { [MOCK_HEADER.tenant]: tenantId, [MOCK_HEADER.user]: userId },
  });
}

async function read<T>(response: Promise<Response>, schema: Parser<{ items: T[] }>) {
  const result = await response;
  expect(result.status, result.url).toBe(200);
  return schema.parse(await result.json()).items;
}

function learnerUser(id: string) {
  const learner = mockDb.learners.find((row) => row.id === id)!;
  return mockDb.users.find(
    (row) => row.tenantId === learner.tenantId && row.personId === learner.personId,
  )!.id;
}

function adminUser(tenantId: string) {
  return mockDb.roleAssignments.find(
    (row) => row.tenantId === tenantId && row.roleId === roleId(tenantId, "admin"),
  )!.userId;
}

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  server.resetHandlers();
  resetMockDb();
});
afterAll(() => server.close());

describe("M66 read handlers", () => {
  it.each([rv, TENANT.littleSteps])("returns ordered tenant records for %s", async (tenant) => {
    const load = <T>(path: string, schema: Parser<{ items: T[] }>) =>
      read(get(path, adminUser(tenant), tenant), schema);
    const rows = <T extends { tenantId: string }>(items: readonly T[]) => ofTenant(items, tenant);
    mockDb.tripVersions.reverse();
    mockDb.riskAssessments.reverse();
    mockDb.tripConsents.reverse();
    mockDb.tripRollCalls.reverse();
    const draft = rows(mockDb.tripAiDrafts)[0]!;
    mockDb.tripAiDrafts.push({ ...draft, id: "earlier-draft", createdAt: "2026-11-20T08:00:00Z" });
    expect(await load("/trips", TripPage)).toEqual(
      rows(mockDb.trips).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    );
    expect(await load("/trip-consents", ConsentPage)).toEqual(
      rows(mockDb.tripConsents).sort((a, b) => a.at.localeCompare(b.at)),
    );
    expect(await load("/trip-payments", PaymentPage)).toEqual(rows(mockDb.tripPayments));
    expect(await load("/trip-ai-drafts", DraftPage)).toEqual(
      rows(mockDb.tripAiDrafts).sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    );
    for (const trip of rows(mockDb.trips)) {
      const query = `?tripId=${trip.id}`;
      const versions = rows(mockDb.tripVersions)
        .filter((row) => row.tripId === trip.id)
        .sort((a, b) => a.version - b.version);
      expect(await load(`/trip-versions${query}`, VersionPage)).toEqual(versions);
      expect(await load(`/risk-assessments${query}`, RiskPage)).toEqual(
        versions.flatMap((version) =>
          rows(mockDb.riskAssessments).filter((row) => row.tripVersionId === version.id),
        ),
      );
      expect(await load(`/trip-roll-calls${query}`, RollPage)).toEqual(
        rows(mockDb.tripRollCalls)
          .filter((row) => row.tripId === trip.id)
          .sort((a, b) => a.takenAt.localeCompare(b.takenAt)),
      );
    }
  });

  it("filters trips, consent, payments and drafts", async () => {
    expect(await read(get("/trips?status=completed"), TripPage)).toHaveLength(1);
    expect(await read(get(`/trip-consents?tripId=${museum}`), ConsentPage)).toHaveLength(2);
    expect(
      await read(get(`/trip-consents?learnerId=${LEARNER.rvOliver}`), ConsentPage),
    ).toHaveLength(1);
    expect(await read(get(`/trip-payments?tripId=${TRIP.rv.camp}`), PaymentPage)).toEqual([]);
    expect(await read(get(`/trip-ai-drafts?tripId=${museum}`), DraftPage)).toHaveLength(1);
    expect(await read(get("/trip-ai-drafts?decision=rejected"), DraftPage)).toHaveLength(1);
  });

  it("scopes leaders and trip staff to active staffed trips", async () => {
    const trip = mockDb.trips.find((row) => row.id === museum)!;
    const user = mockDb.users.find((row) => row.id === USER.rvTom)!;
    const staff = mockDb.roleProfiles.find(
      (row) => row.tenantId === rv && row.kind === "staff" && row.personId === user.personId,
    )!;
    for (const row of ofTenant(mockDb.trips, rv)) {
      row.leaderStaffProfileId = "other-leader";
      row.staffStaffProfileIds = [];
    }
    expect(await read(get("/trips", user.id), TripPage)).toEqual([]);
    expect((await get(`/trip-versions?tripId=${museum}`, user.id)).status).toBe(404);
    for (const leader of [true, false]) {
      trip.leaderStaffProfileId = leader ? staff.id : "other-leader";
      trip.staffStaffProfileIds = leader ? [] : [staff.id];
      expect(await read(get("/trips", user.id), TripPage)).toEqual([trip]);
      expect(await read(get(`/trip-versions?tripId=${museum}`, user.id), VersionPage)).toHaveLength(
        1,
      );
      expect(await read(get(`/risk-assessments?tripId=${museum}`, user.id), RiskPage)).toHaveLength(
        1,
      );
      expect(await read(get(`/trip-consents?tripId=${museum}`, user.id), ConsentPage)).toHaveLength(
        2,
      );
      expect(await read(get(`/trip-roll-calls?tripId=${museum}`, user.id), RollPage)).toEqual(
        ofTenant(mockDb.tripRollCalls, rv),
      );
      expect(await read(get(`/trip-payments?tripId=${museum}`, user.id), PaymentPage)).toEqual([]);
    }
    staff.effectiveTo = "2000-01-01";
    expect((await get(`/trip-versions?tripId=${museum}`, user.id)).status).toBe(404);
  });

  it("limits family trips, consent, payments and marks to own learners", async () => {
    const trip = mockDb.trips.find((row) => row.id === museum)!;
    const original = structuredClone(trip);
    const originalCalls = structuredClone(mockDb.tripRollCalls);
    const gallery = mockDb.trips.find((row) => row.id === TRIP.rv.gallery)!;
    gallery.status = "planning";
    const consent = mockDb.tripConsents.find((row) => row.learnerId === LEARNER.rvOliver)!;
    mockDb.tripConsents.push({
      ...consent,
      id: "other-guardian-consent",
      guardianPersonId: "other-guardian",
    });
    const call = mockDb.tripRollCalls[0]!;
    mockDb.tripRollCalls.push({
      ...call,
      id: "other-learner-call",
      marks: call.marks.filter((mark) => mark.learnerId === LEARNER.rvLeo),
    });
    const learner = learnerUser(LEARNER.rvOliver);
    for (const user of [USER.rvGrace, learner]) {
      const trips = await read(get("/trips", user), TripPage);
      expect(trips).toEqual([
        ...(user === USER.rvGrace ? [mockDb.trips.find((row) => row.id === TRIP.rv.camp)!] : []),
        { ...trip, learnerIds: [LEARNER.rvOliver] },
      ]);
      expect((await get(`/trip-versions?tripId=${gallery.id}`, user)).status).toBe(404);
      expect(await read(get(`/trip-versions?tripId=${museum}`, user), VersionPage)).toHaveLength(1);
      expect((await get(`/risk-assessments?tripId=${museum}`, user)).status).toBe(404);
      expect(await read(get(`/trip-consents?tripId=${museum}`, user), ConsentPage)).toEqual(
        user === learner ? [consent, mockDb.tripConsents.at(-1)] : [consent],
      );
      expect(await read(get("/trip-payments", user), PaymentPage)).toEqual(
        mockDb.tripPayments.filter((row) => row.learnerId === LEARNER.rvOliver),
      );
      expect(await read(get(`/trip-roll-calls?tripId=${museum}`, user), RollPage)).toEqual(
        originalCalls.map((row) => ({
          ...row,
          marks: row.marks.filter((mark) => mark.learnerId === LEARNER.rvOliver),
        })),
      );
    }
    expect(trip).toEqual(original);
    expect(mockDb.tripRollCalls.slice(0, originalCalls.length)).toEqual(originalCalls);
  });

  it("denies AI drafts and foreign trips", async () => {
    for (const user of [USER.rvGrace, USER.rvTom, learnerUser(LEARNER.rvOliver)]) {
      expect((await get("/trip-ai-drafts", user)).status).toBe(403);
    }
    for (const path of [
      "/trip-versions",
      "/risk-assessments",
      "/trip-consents",
      "/trip-payments",
      "/trip-roll-calls",
      "/trip-ai-drafts",
    ]) {
      expect((await get(`${path}?tripId=${TRIP.ls.garden}`)).status).toBe(404);
    }
  });

  it.each([
    ["/trips", "status", "Private destination"],
    ["/trip-versions", "tripId", ""],
    ["/risk-assessments", "tripId", ""],
    ["/trip-consents", "tripId", ""],
    ["/trip-consents", "learnerId", ""],
    ["/trip-payments", "tripId", ""],
    ["/trip-roll-calls", "tripId", ""],
    ["/trip-ai-drafts", "tripId", ""],
    ["/trip-ai-drafts", "decision", "Private hazard"],
  ])("rejects invalid %s filters without echoing values", async (path, filter, value) => {
    const response = await get(`${path}?${filter}=${encodeURIComponent(value)}`);
    expect(response.status).toBe(400);
    const { error } = ApiErrorSchema.parse(await response.json());
    expect(error.code).toBe("invalid_request");
    expect(error.details).toEqual([{ path: filter, message: "Invalid filter value" }]);
  });

  it.each(["/trip-versions", "/risk-assessments", "/trip-roll-calls"])(
    "requires tripId for %s",
    async (path) => {
      const response = await get(path);
      expect(response.status).toBe(400);
      expect(ApiErrorSchema.parse(await response.json()).error.code).toBe("invalid_request");
    },
  );
});
