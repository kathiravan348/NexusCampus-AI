import { TripConsentFileUploadSchema } from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, expect, it } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import { LEARNER, TENANT, USER } from "../fixtures";
import { server } from "../node";
import { sha256Hex } from "./m66-file-store";

const tenant = TENANT.riverside;
function post(path: string, body: unknown, user: string) {
  return fetch(`http://localhost/api/v1${path}`, {
    method: "POST",
    headers: {
      [MOCK_HEADER.tenant]: tenant,
      [MOCK_HEADER.user]: user,
      "Content-Type": "application/json",
      "Idempotency-Key": crypto.randomUUID(),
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

it("records consent per version and permits only linked guardians", async () => {
  const trip = mockDb.trips.find(
    (t) => t.tenantId === tenant && t.learnerIds.includes(LEARNER.rvOliver),
  )!;
  trip.status = "open_for_consent";
  const body = {
    tripId: trip.id,
    learnerId: LEARNER.rvOliver,
    guardianPersonId: null,
    decision: "given",
    medicalNoteShared: false,
    signatureMethod: "portal_click",
    paperFileId: null,
  };
  expect((await post("/trip-consents", body, USER.rvGrace)).status).toBe(201);
  expect(mockDb.tripConsents.at(-1)?.tripVersion).toBe(trip.currentVersion);
  expect(
    (await post("/trip-consents", { ...body, decision: "withdrawn" }, USER.rvGrace)).status,
  ).toBe(201);
  expect(
    (await post("/trip-consents", { ...body, learnerId: LEARNER.rvLeo }, USER.rvGrace)).status,
  ).toBe(404);
  trip.status = "planning";
  expect((await post("/trip-consents", body, USER.rvGrace)).status).toBe(404);
});

it("records an append-only roll call and rejects another device", async () => {
  const trip = mockDb.trips.find((t) => t.tenantId === tenant)!;
  const user = mockDb.users.find((u) => u.id === USER.rvTom)!;
  const staff = mockDb.roleProfiles.find(
    (p) => p.tenantId === tenant && p.kind === "staff" && p.personId === user.personId,
  )!;
  trip.status = "running";
  trip.leaderStaffProfileId = staff.id;
  const body = {
    tripId: trip.id,
    point: "Departure",
    takenAt: new Date().toISOString(),
    marks: [{ learnerId: trip.learnerIds[0], status: "present" }],
    clientId: crypto.randomUUID(),
    deviceId: "device-1",
  };
  const count = mockDb.tripRollCalls.length;
  expect((await post("/trip-roll-calls", body, user.id)).status).toBe(201);
  expect((await post("/trip-roll-calls", body, user.id)).status).toBe(200);
  expect(mockDb.tripRollCalls).toHaveLength(count + 1);
  expect((await post("/trip-roll-calls", { ...body, deviceId: "device-2" }, user.id)).status).toBe(
    409,
  );
  const invalid = await post(
    "/trip-roll-calls",
    {
      ...body,
      clientId: crypto.randomUUID(),
      marks: [{ learnerId: "private-learner", status: "present" }],
    },
    user.id,
  );
  expect(invalid.status).toBe(409);
  expect(await invalid.text()).not.toContain("private-learner");
  trip.leaderStaffProfileId = "other-staff";
  trip.staffStaffProfileIds = [];
  expect((await post("/trip-roll-calls", body, user.id)).status).toBe(404);
});

it("debits the learner wallet once and keeps payment errors free of values", async () => {
  const learner = mockDb.learners.find((l) => l.id === LEARNER.rvOliver)!;
  const trip = mockDb.trips.find(
    (t) => t.tenantId === tenant && t.learnerIds.includes(learner.id),
  )!;
  trip.status = "open_for_consent";
  const plan = mockDb.tripVersions.find(
    (v) => v.tripId === trip.id && v.version === trip.currentVersion,
  )!;
  const wallet = mockDb.wallets.find(
    (w) =>
      w.tenantId === tenant &&
      w.holderKind === "learner" &&
      w.holderRefId === learner.roleProfileId,
  )!;
  wallet.status = "active";
  plan.currency = wallet.currency;
  plan.costPerLearner = 100;
  wallet.balance = 1000;
  mockDb.tripPayments = mockDb.tripPayments.filter(
    (p) => !(p.tripId === trip.id && p.learnerId === learner.id),
  );
  const count = mockDb.walletEntries.length;
  const body = {
    tripId: trip.id,
    learnerId: learner.id,
    method: "wallet",
    providerReference: null,
  };
  expect((await post("/trip-payments", body, USER.rvGrace)).status).toBe(201);
  expect(wallet.balance).toBe(900);
  expect(mockDb.walletEntries).toHaveLength(count + 1);
  expect(mockDb.walletEntries.at(-1)).toMatchObject({
    kind: "purchase",
    sourceModule: "M66",
    amount: -100,
  });
  const response = await post("/trip-payments", body, USER.rvGrace);
  expect(response.status).toBe(409);
  expect(await response.text()).not.toContain(learner.id);
  expect(mockDb.walletEntries).toHaveLength(count + 1);
  expect(mockDb.auditEvents.at(-1)?.changes.every((c) => typeof c.field === "string")).toBe(true);
});

it("requires a completed file for the same trip and learner, used only once", async () => {
  const learner = mockDb.learners.find((l) => l.id === LEARNER.rvOliver)!;
  const trip = mockDb.trips.find(
    (t) => t.tenantId === tenant && t.learnerIds.includes(learner.id),
  )!;
  trip.status = "open_for_consent";
  const guardian = mockDb.guardianRelationships.find(
    (r) => r.tenantId === tenant && r.learnerPersonId === learner.personId,
  )!;
  const bytes = new TextEncoder().encode("%PDF");
  async function initiate(learnerId: string) {
    const response = await post(
      "/trip-consent-files/uploads",
      {
        tripId: trip.id,
        learnerId,
        contentType: "application/pdf",
        sizeBytes: bytes.length,
        sha256: await sha256Hex(bytes),
      },
      USER.rvHelen,
    );
    expect(response.status).toBe(201);
    return TripConsentFileUploadSchema.parse(await response.json());
  }
  async function finish(file: Awaited<ReturnType<typeof initiate>>) {
    const form = new FormData();
    form.append("file", new Blob([bytes], { type: "application/pdf" }));
    expect((await fetch(file.upload.url, { method: "POST", body: form })).status).toBe(204);
    expect(
      (await post(`/trip-consent-files/${file.fileId}/complete`, {}, USER.rvHelen)).status,
    ).toBe(200);
  }
  const file = await initiate(learner.id);
  const body = {
    tripId: trip.id,
    learnerId: learner.id,
    guardianPersonId: guardian.guardianPersonId,
    decision: "given",
    medicalNoteShared: false,
    signatureMethod: "paper_scan",
    paperFileId: file.fileId,
  };
  async function rejected(paperFileId: string) {
    const response = await post("/trip-consents", { ...body, paperFileId }, USER.rvHelen);
    expect(response.status).toBe(422);
    expect(await response.json()).toMatchObject({
      error: { details: [{ path: "paperFileId", message: "Invalid field" }] },
    });
  }
  await rejected(file.fileId);
  const other = trip.learnerIds.find((id) => id !== learner.id)!;
  const otherFile = await initiate(other);
  await finish(otherFile);
  await rejected(otherFile.fileId);
  await finish(file);
  expect((await post("/trip-consents", body, USER.rvHelen)).status).toBe(201);
  await rejected(file.fileId);
});

it("lets only the adult learner sign their current version", async () => {
  const learner = mockDb.learners.find((x) => x.id === LEARNER.rvOliver)!;
  const person = mockDb.people.find((x) => x.id === learner.personId)!;
  const login = mockDb.users.find((x) => x.personId === person.id)!;
  const trip = mockDb.trips.find((x) => x.learnerIds.includes(learner.id))!;
  trip.status = "open_for_consent";
  const body = {
    tripId: trip.id,
    learnerId: learner.id,
    tripVersion: trip.currentVersion,
    guardianPersonId: null,
    decision: "given",
    medicalNoteShared: false,
    signatureMethod: "portal_click",
    paperFileId: null,
  };
  expect((await post("/trip-consents", body, login.id)).status).toBe(404);
  person.isMinor = false;
  expect((await post("/trip-consents", body, USER.rvGrace)).status).toBe(404);
  expect(
    (await post("/trip-consents", { ...body, tripVersion: trip.currentVersion + 1 }, login.id))
      .status,
  ).toBe(409);
  expect((await post("/trip-consents", body, login.id)).status).toBe(201);
  expect(mockDb.tripConsents.at(-1)?.guardianPersonId).toBe(person.id);
});
