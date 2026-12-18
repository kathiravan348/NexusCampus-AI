import { AllergySchema, HealthIncidentSchema, ImmunisationSchema } from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import {
  ALLERGY,
  CAMPUS,
  CLINIC_VISIT,
  EMERGENCY_EVENT,
  LEARNER,
  TENANT,
  USER,
  roleId,
} from "../fixtures";
import { server } from "../node";

const RV = TENANT.riverside;
const allergyInput = {
  allergen: "Private allergen",
  allergenTags: ["peanuts"],
  severity: "severe",
  reaction: "Private reaction",
  emergencyPlanFileId: null,
};
const allergy = { ...allergyInput, learnerId: LEARNER.rvLeo };
const allergyUpdate = { ...allergyInput, reaction: "Private updated reaction" };
const immunisation = {
  learnerId: LEARNER.rvOliver,
  vaccine: "Private vaccine",
  doseNumber: 1,
  givenOn: "2026-10-20",
  source: "clinic",
  evidenceFileId: null,
};
const incident = {
  campusId: CAMPUS.riversideNorth,
  learnerId: LEARNER.rvOliver,
  occurredAt: "2026-12-03T10:00:00Z",
  place: "Private incident location",
  description: "Private incident description",
  injury: "minor",
  emergencyEventId: EMERGENCY_EVENT.rvStorm,
  clinicVisitId: CLINIC_VISIT.rvOliverStorm,
  guardianNotifiedAt: "2026-12-03T10:20:00Z",
};

function request(
  method: "POST" | "PATCH",
  path: string,
  body: unknown,
  {
    userId = USER.rvHelen,
    tenantId = RV,
    key = crypto.randomUUID(),
  }: {
    userId?: string;
    tenantId?: string;
    key?: string;
  } = {},
) {
  return fetch(`http://localhost/api/v1${path}`, {
    method,
    headers: {
      [MOCK_HEADER.tenant]: tenantId,
      [MOCK_HEADER.user]: userId,
      "Content-Type": "application/json",
      ...(key ? { "Idempotency-Key": key } : {}),
    },
    body: JSON.stringify(body),
  });
}

function assertNoClinicalText(value: unknown) {
  const text = JSON.stringify(value);
  for (const secret of [
    allergy.allergen,
    allergy.reaction,
    allergyUpdate.reaction,
    immunisation.vaccine,
    incident.place,
    incident.description,
  ]) {
    expect(text).not.toContain(secret);
  }
}

async function read(response: Response, status: number) {
  expect(response.status).toBe(status);
  const body: unknown = await response.json();
  if (status >= 400) assertNoClinicalText(body);
  return body;
}

function consoleSpies() {
  return (["debug", "info", "log", "warn", "error"] as const).map((level) =>
    vi.spyOn(console, level),
  );
}

const writeAudit = () => mockDb.auditEvents.filter((event) => event.moduleId === "M61");
let spies: ReturnType<typeof consoleSpies>;

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
beforeEach(() => {
  spies = consoleSpies();
});
afterEach(() => {
  try {
    for (const event of writeAudit()) assertNoClinicalText(event);
    for (const spy of spies) assertNoClinicalText(spy.mock.calls);
  } finally {
    vi.restoreAllMocks();
    server.resetHandlers();
    resetMockDb();
  }
});
afterAll(() => server.close());

it("stores and replays each write with exactly one field-only audit event", async () => {
  const key = "same-key-on-different-paths";
  const post = (path: string, body: unknown) => request("POST", path, body, { key });
  const allergyRow = AllergySchema.parse(await read(await post("/allergies", allergy), 201));
  expect(allergyRow).toMatchObject(allergy);
  expect(await read(await post("/allergies", allergy), 200)).toEqual(allergyRow);

  const path = `/allergies/${allergyRow.id}`;
  const updated = AllergySchema.parse(
    await read(await request("PATCH", path, allergyUpdate, { key }), 200),
  );
  expect(updated).toMatchObject({ ...allergyUpdate, learnerId: allergy.learnerId });
  expect(await read(await request("PATCH", path, allergyUpdate, { key }), 200)).toEqual(updated);

  const shot = ImmunisationSchema.parse(
    await read(await post("/immunisations", immunisation), 201),
  );
  expect(shot).toMatchObject(immunisation);
  expect(await read(await post("/immunisations", immunisation), 200)).toEqual(shot);

  const report = HealthIncidentSchema.parse(
    await read(await post("/health-incidents", incident), 201),
  );
  expect(report).toMatchObject(incident);
  expect(await read(await post("/health-incidents", incident), 200)).toEqual(report);

  expect(mockDb.allergies.filter(({ allergen }) => allergen === allergy.allergen)).toEqual([
    updated,
  ]);
  expect(mockDb.immunisations.filter(({ vaccine }) => vaccine === immunisation.vaccine)).toEqual([
    shot,
  ]);
  expect(
    mockDb.healthIncidents.filter(({ description }) => description === incident.description),
  ).toEqual([report]);
  expect(allergyRow.verifiedByStaffProfileId).toBeTruthy();
  expect(updated.verifiedByStaffProfileId).toBe(allergyRow.verifiedByStaffProfileId);
  expect(shot.recordedByStaffProfileId).toBe(updated.verifiedByStaffProfileId);
  expect(report.reportedByStaffProfileId).toBe(updated.verifiedByStaffProfileId);

  const expected = [
    ["allergy", allergyRow.id, Object.keys(allergyRow)],
    [
      "allergy",
      updated.id,
      [...Object.keys(allergyUpdate), "verifiedByStaffProfileId", "updatedAt"],
    ],
    ["immunisation", shot.id, Object.keys(shot)],
    ["healthIncident", report.id, Object.keys(report)],
  ] as const;
  expect(writeAudit()).toHaveLength(expected.length);
  for (const [index, [targetType, targetId, fields]] of expected.entries()) {
    const event = writeAudit()[index]!;
    expect(event).toMatchObject({
      action: "m61.health.record",
      actorId: USER.rvHelen,
      targetType,
      targetId,
    });
    expect(event.changes.map(({ field }) => field).sort()).toEqual([...fields].sort());
  }
});

it("validates notices, tenant references, allergy plans, and administration dates", async () => {
  const post = (path: string, body: unknown) => request("POST", path, body);
  await read(
    await post("/allergies", { ...allergy, severity: "anaphylaxis", emergencyPlanFileId: null }),
    422,
  );
  await read(await post("/allergies", { ...allergy, learnerId: LEARNER.lsKavya }), 422);
  await read(await post("/immunisations", { ...immunisation, givenOn: "2999-01-01" }), 422);
  await read(await post("/health-incidents", { ...incident, guardianNotifiedAt: null }), 422);
  await read(await post("/health-incidents", { ...incident, learnerId: LEARNER.rvLeo }), 422);
  await read(
    await post("/health-incidents", { ...incident, emergencyEventId: "unknown-event" }),
    422,
  );
  await read(
    await request("PATCH", `/allergies/${ALLERGY.rvLeoPeanut}`, allergyUpdate, {
      tenantId: TENANT.littleSteps,
      userId: USER.lsPriya,
    }),
    404,
  );
  expect(writeAudit()).toHaveLength(0);
});

it("requires an idempotency key on each L1 endpoint", async () => {
  await read(await request("POST", "/allergies", allergy, { key: "" }), 422);
  await read(
    await request("PATCH", `/allergies/${ALLERGY.rvLeoPeanut}`, allergyUpdate, { key: "" }),
    422,
  );
  await read(await request("POST", "/immunisations", immunisation, { key: "" }), 422);
  await read(await request("POST", "/health-incidents", incident, { key: "" }), 422);
  expect(writeAudit()).toHaveLength(0);
});

it("denies all L1 writes to teachers, guardians, and a dose-only role", async () => {
  for (const role of mockDb.roles.filter((row) => row.tenantId === RV)) {
    role.permissions = role.permissions.filter((permission) => !permission.startsWith("m61."));
  }
  mockDb.roles
    .find((row) => row.id === roleId(RV, "admin"))!
    .permissions.push("m61.medication.administer");
  for (const userId of [USER.rvTom, USER.rvGrace, USER.rvHelen]) {
    await read(await request("POST", "/allergies", allergy, { userId }), 403);
    await read(
      await request("PATCH", `/allergies/${ALLERGY.rvLeoPeanut}`, allergyUpdate, { userId }),
      403,
    );
    await read(await request("POST", "/immunisations", immunisation, { userId }), 403);
    await read(await request("POST", "/health-incidents", incident, { userId }), 403);
  }
  expect(writeAudit()).toHaveLength(0);
});

it("keeps unchanged fixture plan ids editable but rejects newly supplied unknown ids", async () => {
  const stored = mockDb.allergies.find((row) => row.id === ALLERGY.rvLeoPeanut)!;
  const patch = {
    ...allergyUpdate,
    severity: stored.severity,
    emergencyPlanFileId: stored.emergencyPlanFileId,
  };
  const path = `/allergies/${stored.id}`;
  await read(await request("PATCH", path, patch), 200);
  await read(await request("PATCH", path, { ...patch, emergencyPlanFileId: "unknown" }), 422);
  await read(
    await request("POST", "/immunisations", { ...immunisation, evidenceFileId: "unknown" }),
    422,
  );
  expect(writeAudit()).toHaveLength(1);
});
