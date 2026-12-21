import { ClinicVisitSchema, MedicationAdministrationSchema } from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import { CAMPUS, CLINIC_VISIT, MEDICATION_ORDER, TENANT, USER, roleId } from "../fixtures";
import { server } from "../node";

const RV = TENANT.riverside;
const COMPLAINT = "Private initial symptom";
const ASSESSMENT = "Private assessment";
const NOTE = "Private administration note";
const ARRIVED_AT = "2026-10-21T09:00:00Z";
const visitInput = () => ({
  clientId: crypto.randomUUID(),
  deviceId: "clinic-device",
  campusId: CAMPUS.riversideNorth,
  patientKind: "learner",
  patientRefId: mockDb.clinicVisits.find((row) => row.id === CLINIC_VISIT.rvOliverStorm)!
    .patientRefId,
  arrivedAt: ARRIVED_AT,
  complaint: COMPLAINT,
});
const closeInput = {
  leftAt: "2026-10-21T09:30:00Z",
  assessment: ASSESSMENT,
  outcome: "rested",
  guardianNotifiedAt: null,
};
const doseInput = () => ({
  clientId: crypto.randomUUID(),
  deviceId: null,
  orderId: MEDICATION_ORDER.rvMiaInhaler,
  givenAt: "2026-10-21T09:40:00Z",
  outcome: "given",
  note: NOTE,
});

async function post(
  path: string,
  body: unknown,
  {
    userId = USER.rvHelen,
    tenantId = RV,
    key,
  }: {
    userId?: string;
    tenantId?: string;
    key?: string;
  } = {},
) {
  return fetch(`http://localhost/api/v1${path}`, {
    method: "POST",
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
  for (const secret of [COMPLAINT, ASSESSMENT, NOTE]) expect(text).not.toContain(secret);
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

it("dedupes concurrent opens and closes and appends one chained audit event per change", async () => {
  const input = visitInput();
  const count = mockDb.clinicVisits.length;
  const responses = await Promise.all([
    post("/clinic-visits", input),
    post("/clinic-visits", input),
  ]);
  responses.sort((a, b) => b.status - a.status);
  const visit = ClinicVisitSchema.parse(await read(responses[0]!, 201));
  expect(await read(responses[1]!, 200)).toEqual(visit);
  expect(mockDb.clinicVisits).toHaveLength(count + 1);
  expect(visit).toMatchObject({ ...input, leftAt: null, outcome: null });
  expect(
    mockDb.roleProfiles.find((profile) => profile.id === visit.seenByStaffProfileId),
  ).toMatchObject({ tenantId: RV, kind: "staff" });

  const path = `/clinic-visits/${visit.id}/close`;
  const closures = await Promise.all([
    post(path, closeInput, { key: "close-replay" }),
    post(path, closeInput, { key: "close-replay" }),
  ]);
  const closed = ClinicVisitSchema.parse(await read(closures[0]!, 200));
  expect(closed).toMatchObject(closeInput);
  expect(await read(closures[1]!, 200)).toEqual(closed);
  await read(await post(path, closeInput), 409);
  expect(await read(await post("/clinic-visits", input), 200)).toEqual(closed);

  const events = writeAudit();
  expect(events).toHaveLength(2);
  expect(events[1]?.prevHash).toBe(events[0]?.hash);
  for (const event of events) {
    expect(event).toMatchObject({
      action: "m61.health.record",
      targetType: "clinicVisit",
      targetId: visit.id,
      actorId: USER.rvHelen,
    });
  }
  expect(events[0]?.changes.map(({ field }) => field).sort()).toEqual(Object.keys(visit).sort());
  expect(events[1]?.changes.map(({ field }) => field).sort()).toEqual(
    [...Object.keys(closeInput), "updatedAt"].sort(),
  );
});

it("validates tenant, patient, timing, and learner notice before storing changes", async () => {
  const input = visitInput();
  const closedElsewhere = `/clinic-visits/${CLINIC_VISIT.rvOliverStorm}/close`;
  await read(
    await post(closedElsewhere, closeInput, {
      tenantId: TENANT.littleSteps,
      userId: USER.lsPriya,
    }),
    404,
  );
  for (const invalid of [
    { ...input, patientKind: "staff" },
    { ...input, campusId: "unknown-campus" },
    { ...input, arrivedAt: "2999-01-01T00:00:00Z" },
    { ...input, [COMPLAINT]: ASSESSMENT },
  ]) {
    await read(await post("/clinic-visits", invalid), 422);
  }
  const visit = ClinicVisitSchema.parse(await read(await post("/clinic-visits", input), 201));
  const path = `/clinic-visits/${visit.id}/close`;
  await read(await post(path, { ...closeInput, outcome: "sent_home" }), 422);
  await read(await post(path, { ...closeInput, leftAt: "2026-10-20T09:30:00Z" }), 422);
  expect(mockDb.clinicVisits.find((row) => row.id === visit.id)?.leftAt).toBeNull();
  expect(writeAudit()).toHaveLength(1);
});

it("rejects doses after the order's end date in tenant time", async () => {
  // Apex uses Asia/Kolkata. 19:00 UTC is the next calendar day there.
  await read(
    await post(
      "/medication-administrations",
      {
        ...doseInput(),
        orderId: MEDICATION_ORDER.axDivyaDailyEnded,
        givenAt: "2026-11-20T19:00:00Z",
      },
      { tenantId: TENANT.apex, userId: USER.axKarthik },
    ),
    422,
  );
  expect(writeAudit()).toHaveLength(0);
});

it("allows a dose-only role, dedupes doses, and rejects that role on visits", async () => {
  for (const role of mockDb.roles.filter((row) => row.tenantId === RV)) {
    role.permissions = role.permissions.filter((permission) => !permission.startsWith("m61."));
  }
  mockDb.roles
    .find((row) => row.id === roleId(RV, "admin"))!
    .permissions.push("m61.medication.administer");
  const input = doseInput();
  const count = mockDb.medicationAdministrations.length;
  const dose = MedicationAdministrationSchema.parse(
    await read(await post("/medication-administrations", input), 201),
  );
  expect(dose).toMatchObject(input);
  expect(await read(await post("/medication-administrations", input), 200)).toEqual(dose);
  expect(mockDb.medicationAdministrations).toHaveLength(count + 1);
  await read(await post("/clinic-visits", visitInput()), 403);
  await read(await post("/medication-orders", {}, { key: "order" }), 403);
  await read(
    await post(`/medication-orders/${MEDICATION_ORDER.rvMiaInhaler}/end`, {}, { key: "end" }),
    403,
  );
  await read(await post(`/clinic-visits/${CLINIC_VISIT.rvOliverStorm}/close`, closeInput), 403);
  expect(writeAudit()).toHaveLength(1);
  expect(writeAudit()[0]).toMatchObject({
    action: "m61.medication.administer",
    targetType: "medicationAdministration",
    targetId: dose.id,
  });
  expect(
    writeAudit()[0]
      ?.changes.map(({ field }) => field)
      .sort(),
  ).toEqual(Object.keys(dose).sort());
});

it("rejects replay of a clientId assigned to a different staff profile", async () => {
  const previous = mockDb.clinicVisits.find((row) => row.id === CLINIC_VISIT.rvOliverStorm)!;
  const visit = ClinicVisitSchema.parse(
    await read(await post("/clinic-visits", visitInput()), 201),
  );
  const otherVisitClientId = crypto.randomUUID();
  mockDb.clinicVisits.push({
    ...previous,
    id: "other-staff-visit",
    clientId: otherVisitClientId,
    seenByStaffProfileId: "other-staff-profile",
  });
  await read(await post("/clinic-visits", { ...visitInput(), clientId: otherVisitClientId }), 409);

  const dose = MedicationAdministrationSchema.parse(
    await read(await post("/medication-administrations", doseInput()), 201),
  );
  const otherDoseClientId = crypto.randomUUID();
  mockDb.medicationAdministrations.push({
    ...dose,
    id: "other-staff-dose",
    clientId: otherDoseClientId,
    givenByStaffProfileId: "other-staff-profile",
  });
  await read(
    await post("/medication-administrations", { ...doseInput(), clientId: otherDoseClientId }),
    409,
  );
  expect(writeAudit().map(({ targetId }) => targetId)).toEqual([visit.id, dose.id]);
});

it("denies teachers, guardians, viewers without an active staff profile, and disabled tenants", async () => {
  async function denied(userId: string = USER.rvHelen) {
    await read(await post("/clinic-visits", visitInput(), { userId }), 403);
    await read(
      await post(`/clinic-visits/${CLINIC_VISIT.rvOliverStorm}/close`, closeInput, { userId }),
      403,
    );
    await read(await post("/medication-administrations", doseInput(), { userId }), 403);
  }

  await denied(USER.rvTom);
  await denied(USER.rvGrace);
  const profiles = mockDb.roleProfiles;
  mockDb.roleProfiles = profiles.filter((row) => row.tenantId !== RV || row.kind !== "staff");
  await denied();
  mockDb.roleProfiles = profiles;
  mockDb.entitlements = mockDb.entitlements.filter(
    (entry) => entry.tenantId !== RV || entry.moduleId !== "M61",
  );
  await denied();
  expect(writeAudit()).toHaveLength(0);
});
