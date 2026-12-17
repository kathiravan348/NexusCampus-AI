import {
  AllergySchema,
  ClinicVisitSchema,
  HealthIncidentSchema,
  ImmunisationSchema,
  MedicationAdministrationSchema,
  MedicationOrderSchema,
  pageSchema,
} from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import {
  CAMPUS,
  CLINIC_VISIT,
  EMERGENCY_EVENT,
  HEALTH_INCIDENT,
  LEARNER,
  MEDICATION_ORDER,
  TENANT,
  USER,
  roleId,
} from "../fixtures";
import { server } from "../node";
import type { Parser } from "./route";

const { littleSteps: ls, riverside: rv, northbridge: nb, apex: ax, harmony: hm } = TENANT;
const ADMINS = [
  [ls, USER.lsPriya],
  [rv, USER.rvHelen],
  [nb, USER.nbRobert],
  [ax, USER.axKarthik],
  [hm, USER.hmWeiLing],
] as const;

type ListParser = Parser<{ items: readonly { id: string }[] }>;
const LISTS: readonly (readonly [string, ListParser, keyof typeof mockDb])[] = [
  ["/clinic-visits", pageSchema(ClinicVisitSchema), "clinicVisits"],
  ["/allergies", pageSchema(AllergySchema), "allergies"],
  ["/immunisations", pageSchema(ImmunisationSchema), "immunisations"],
  ["/health-incidents", pageSchema(HealthIncidentSchema), "healthIncidents"],
  ["/medication-orders", pageSchema(MedicationOrderSchema), "medicationOrders"],
  [
    "/medication-administrations",
    pageSchema(MedicationAdministrationSchema),
    "medicationAdministrations",
  ],
];

const RV = {
  visits: "/clinic-visits",
  visit: `/clinic-visits/${CLINIC_VISIT.rvOliverStorm}`,
  allergies: "/allergies",
  immunisations: "/immunisations",
  incidents: "/health-incidents",
  incident: `/health-incidents/${HEALTH_INCIDENT.rvOliverStorm}`,
  orders: "/medication-orders",
  doses: "/medication-administrations",
} as const;

function get(path: string, userId: string = USER.rvHelen, tenantId: string = rv) {
  return fetch(`http://localhost/api/v1${path}`, {
    headers: { [MOCK_HEADER.tenant]: tenantId, [MOCK_HEADER.user]: userId },
  });
}

async function parse<T>(response: Response, schema: Parser<T>): Promise<T> {
  expect(response.status).toBe(200);
  return schema.parse(await response.json());
}

const ids = (page: { items: readonly { id: string }[] }) => page.items.map((r) => r.id);

/** Every free-text health value in the mock database. */
function clinicalTexts(): string[] {
  return [
    ...mockDb.clinicVisits.flatMap((r) => [r.complaint, r.assessment ?? ""]),
    ...mockDb.healthIncidents.map((r) => r.description),
    ...mockDb.allergies.map((r) => r.allergen),
    ...mockDb.medicationOrders.map((r) => r.instructions),
  ].filter((text) => text.length > 3);
}

function assertNoClinicalText(text: string): void {
  for (const value of clinicalTexts()) expect(text).not.toContain(value);
}

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  server.resetHandlers();
  resetMockDb();
});
afterAll(() => server.close());

describe("M61 read handlers", () => {
  it("serves every list to the admin of each tenant with contract-valid rows", async () => {
    for (const [tenantId, userId] of ADMINS) {
      for (const [path, schema, table] of LISTS) {
        const page = await parse(await get(path, userId, tenantId), schema);
        const expected = (mockDb[table] as readonly { id: string; tenantId: string }[])
          .filter((r) => r.tenantId === tenantId)
          .map((r) => r.id);
        expect(ids(page).sort(), `${tenantId} ${path}`).toEqual(expected.sort());
      }
    }
    await parse(await get(RV.visit), ClinicVisitSchema);
    await parse(await get(RV.incident), HealthIncidentSchema);
  });

  it("narrows rows with each filter", async () => {
    const nbOpen = await parse(
      await get("/clinic-visits?open=true", USER.nbRobert, nb),
      pageSchema(ClinicVisitSchema),
    );
    expect(ids(nbOpen)).toEqual([CLINIC_VISIT.nbSofiaOpen]);
    const staff = await parse(
      await get("/clinic-visits?patientKind=staff"),
      pageSchema(ClinicVisitSchema),
    );
    expect(ids(staff)).toEqual([CLINIC_VISIT.rvStaffHeadache]);
    const north = await parse(
      await get(`/clinic-visits?campusId=${CAMPUS.riversideNorth}&to=2026-12-05T00:00:00Z`),
      pageSchema(ClinicVisitSchema),
    );
    expect(ids(north)).toEqual([CLINIC_VISIT.rvOliverStorm]);
    const severe = await parse(
      await get("/allergies?severity=anaphylaxis"),
      pageSchema(AllergySchema),
    );
    expect(severe.items.map((r) => r.learnerId)).toEqual([LEARNER.rvLeo]);
    const kavya = await parse(
      await get(`/immunisations?learnerId=${LEARNER.lsKavya}`, USER.lsPriya, ls),
      pageSchema(ImmunisationSchema),
    );
    expect(kavya.items).toHaveLength(1);
    const storm = await parse(
      await get(`/health-incidents?emergencyEventId=${EMERGENCY_EVENT.rvStorm}&injury=minor`),
      pageSchema(HealthIncidentSchema),
    );
    expect(ids(storm)).toEqual([HEALTH_INCIDENT.rvOliverStorm]);
    const axAll = await parse(
      await get("/medication-orders", USER.axKarthik, ax),
      pageSchema(MedicationOrderSchema),
    );
    const axActive = await parse(
      await get("/medication-orders?active=true", USER.axKarthik, ax),
      pageSchema(MedicationOrderSchema),
    );
    expect(ids(axAll)).toEqual([MEDICATION_ORDER.axDivyaDailyEnded]);
    expect(axActive.items).toHaveLength(0);
    const doses = await parse(
      await get(
        `/medication-administrations?orderId=${MEDICATION_ORDER.axDivyaDailyEnded}`,
        USER.axKarthik,
        ax,
      ),
      pageSchema(MedicationAdministrationSchema),
    );
    const times = doses.items.map((r) => Date.parse(r.givenAt));
    expect(times).toEqual([...times].sort((a, b) => a - b));
    expect(doses.items).toHaveLength(3);

    expect((await get("/clinic-visits?open=maybe")).status).toBe(400);
    expect((await get("/allergies?severity=fatal")).status).toBe(400);
  });

  it("audits each successful read with ids only and audits no refused read", async () => {
    for (const path of Object.values(RV)) {
      const before = mockDb.auditEvents.length;
      expect((await get(path)).status, path).toBe(200);
      const added = mockDb.auditEvents.slice(before);
      expect(added, path).toHaveLength(1);
      expect(added[0]?.action).toBe("m61.health.read");
      expect(added[0]?.moduleId).toBe("M61");
      expect(added[0]?.changes).toEqual([]);
      assertNoClinicalText(JSON.stringify(added));
    }
    const before = mockDb.auditEvents.length;
    expect((await get(RV.visits, USER.rvTom)).status).toBe(403);
    expect((await get(`/clinic-visits/${CLINIC_VISIT.lsKavyaRash}`)).status).toBe(404);
    expect(mockDb.auditEvents.length).toBe(before);
    const detail = mockDb.auditEvents.filter((e) => e.targetId === CLINIC_VISIT.rvOliverStorm);
    expect(detail).toHaveLength(1);
  });

  it("answers another tenant's id or filter id with 404 and no clinical text", async () => {
    const paths = [
      `/clinic-visits/${CLINIC_VISIT.lsKavyaRash}`,
      `/health-incidents/${HEALTH_INCIDENT.lsIshaanBump}`,
      `/clinic-visits?campusId=${CAMPUS.littleSteps}`,
      `/allergies?learnerId=${LEARNER.lsKavya}`,
      `/immunisations?learnerId=${LEARNER.lsKavya}`,
      `/health-incidents?emergencyEventId=${EMERGENCY_EVENT.lsFireDrill}`,
      `/medication-orders?learnerId=${LEARNER.hmChloe}`,
      `/medication-administrations?orderId=${MEDICATION_ORDER.hmChloeAntihistamine}`,
    ];
    for (const path of paths) {
      const response = await get(path);
      expect(response.status, path).toBe(404);
      assertNoClinicalText(await response.text());
    }
  });

  it("denies teachers, guardians and learners on every endpoint", async () => {
    for (const userId of [USER.rvTom, USER.rvGrace, USER.rvOliver]) {
      for (const path of Object.values(RV)) {
        const response = await get(path, userId);
        expect(response.status, `${userId} ${path}`).toBe(403);
        assertNoClinicalText(await response.text());
      }
    }
  });

  it("lets a role with only medication administer read orders and doses", async () => {
    for (const role of mockDb.roles.filter((r) => r.tenantId === rv)) {
      role.permissions = role.permissions.filter((p) => !p.startsWith("m61."));
    }
    mockDb.roles
      .find((r) => r.id === roleId(rv, "admin"))!
      .permissions.push("m61.medication.administer");
    for (const path of [RV.orders, RV.doses]) expect((await get(path)).status, path).toBe(200);
    for (const path of [
      RV.visits,
      RV.visit,
      RV.allergies,
      RV.immunisations,
      RV.incidents,
      RV.incident,
    ]) {
      expect((await get(path)).status, path).toBe(403);
    }
  });

  it("answers 403 module_disabled when M61 is not entitled", async () => {
    mockDb.entitlements = mockDb.entitlements.filter(
      (e) => !(e.tenantId === rv && e.moduleId === "M61"),
    );
    for (const path of Object.values(RV)) {
      const response = await get(path);
      expect(response.status, path).toBe(403);
      expect(((await response.json()) as { error: { code: string } }).error.code).toBe(
        "module_disabled",
      );
    }
  });
});
