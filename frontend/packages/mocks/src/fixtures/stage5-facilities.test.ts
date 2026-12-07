import * as C from "@nexus/contracts";
import { expect, it } from "vitest";
import { ACADEMIC_CALENDARS } from "./calendars";
import * as F from "./facilities";
import * as F2 from "./facilities-2";
import { STAFF_EMPLOYMENTS } from "./hr";
import { TENANT } from "./ids";
import { ASSETS, STOCK_ITEMS } from "./inventory";
import * as L from "./lab-safety";
import * as L2 from "./lab-safety-2";
import { LEARNERS } from "./learner-records";
import { ROOMS } from "./ops-timetable";
import { PEOPLE } from "./people";
import { ROLE_PROFILES } from "./role-profiles";
import { CAMPUSES, DEMO_TENANTS, INSTITUTIONS } from "./tenants";

type TenantRow = { tenantId: string; id: string };
type Parser = { safeParse(value: unknown): { error?: unknown } };

const sets: [string, Parser, readonly object[]][] = [
  ["facility bookings", C.FacilityBookingSchema, F.FACILITY_BOOKINGS],
  ["maintenance tickets", C.MaintenanceTicketSchema, F.MAINTENANCE_TICKETS],
  ["maintenance plans", C.MaintenancePlanSchema, F2.MAINTENANCE_PLANS],
  ["maintenance AI triages", C.MaintenanceAiTriageSchema, F2.MAINTENANCE_AI_TRIAGES],
  ["lab safety log entries", C.LabSafetyLogEntrySchema, L.LAB_SAFETY_LOG_ENTRIES],
  ["lab risk checks", C.LabRiskCheckSchema, L.LAB_RISK_CHECKS],
  ["equipment calibrations", C.EquipmentCalibrationSchema, L.EQUIPMENT_CALIBRATIONS],
  ["practical competencies", C.PracticalCompetencySchema, L2.PRACTICAL_COMPETENCIES],
  ["practical log entries", C.PracticalLogEntrySchema, L2.PRACTICAL_LOG_ENTRIES],
  ["practical progress", C.PracticalProgressSchema, L2.PRACTICAL_PROGRESS],
];

const LAB_TENANTS = [TENANT.riverside, TENANT.northbridge, TENANT.apex] as const;

function ref<T extends TenantRow>(rows: readonly T[], id: string, tenantId: string): T {
  const row = rows.find((candidate) => candidate.id === id && candidate.tenantId === tenantId);
  if (!row) throw new Error(`Missing fixture reference ${id} in ${tenantId}`);
  return row;
}

function staffRef(id: string | null, tenantId: string) {
  if (id === null) return;
  const profile = ref(ROLE_PROFILES, id, tenantId);
  expect(profile.kind).toBe("staff");
  ref(INSTITUTIONS, profile.institutionId, tenantId);
  if (profile.campusId) {
    expect(ref(CAMPUSES, profile.campusId, tenantId).institutionId).toBe(profile.institutionId);
  }
  expect(
    STAFF_EMPLOYMENTS.some((row) => row.staffProfileId === id && row.tenantId === tenantId),
  ).toBe(true);
}

function unique(keys: readonly string[]) {
  expect(new Set(keys).size).toBe(keys.length);
}

function coversKey<T, K extends keyof T>(rows: readonly T[], key: K, expected: readonly T[K][]) {
  expect(new Set(rows.map((row) => row[key]))).toEqual(new Set(expected));
}

function covers<T>(values: readonly T[], expected: readonly T[]) {
  expect(new Set(values)).toEqual(new Set(expected));
}

function opaqueFileId(id: string | null) {
  if (id === null) return;
  expect(id).not.toMatch(/[/@:\\]/);
}

function datesInYear(tenantId: string, ...values: (string | null)[]) {
  const calendar = ACADEMIC_CALENDARS.find((row) => row.tenantId === tenantId);
  if (!calendar) throw new Error(`Missing calendar for ${tenantId}`);
  for (const value of values) {
    if (value === null) continue;
    const date = value.slice(0, 10);
    expect(date >= calendar.startsOn && date <= calendar.endsOn, `${tenantId}: ${date}`).toBe(true);
  }
}

function strField(row: object, key: "id" | "tenantId"): string | undefined {
  if (!(key in row)) return undefined;
  const value = Reflect.get(row, key);
  return typeof value === "string" ? value : undefined;
}

it.each(sets)("%s parse, have unique IDs and contain no URLs or emails", (name, schema, rows) => {
  expect(rows.length).toBeGreaterThan(0);
  unique(
    rows.flatMap((row) => {
      const id = strField(row, "id");
      return id === undefined ? [] : [id];
    }),
  );
  for (const row of rows) {
    const id = strField(row, "id");
    const tenantId = strField(row, "tenantId");
    if (tenantId !== undefined) {
      expect(DEMO_TENANTS.some((tenant) => tenant.tenantId === tenantId)).toBe(true);
    }
    expect(schema.safeParse(row).error, id ?? name).toBeUndefined();
    expect(JSON.stringify(row), id ?? name).not.toMatch(/(?:[a-z][a-z\d+.-]*:\/\/|www\.|@)/i);
  }
});

it("covers required tenants and every M59 / M89 enum variant", () => {
  const allTenants = Object.values(TENANT);
  for (const rows of [
    F.FACILITY_BOOKINGS,
    F.MAINTENANCE_TICKETS,
    F2.MAINTENANCE_PLANS,
    F2.MAINTENANCE_AI_TRIAGES,
  ]) {
    covers(
      rows.map((row) => row.tenantId),
      allTenants,
    );
  }
  for (const rows of [
    L.LAB_SAFETY_LOG_ENTRIES,
    L.LAB_RISK_CHECKS,
    L.EQUIPMENT_CALIBRATIONS,
    L2.PRACTICAL_COMPETENCIES,
    L2.PRACTICAL_LOG_ENTRIES,
  ]) {
    for (const tenantId of LAB_TENANTS) {
      expect(rows.some((row) => row.tenantId === tenantId)).toBe(true);
    }
  }
  coversKey(F.FACILITY_BOOKINGS, "status", C.FacilityBookingStatusSchema.options);
  coversKey(F.MAINTENANCE_TICKETS, "category", C.MaintenanceCategorySchema.options);
  coversKey(F.MAINTENANCE_TICKETS, "priority", C.MaintenancePrioritySchema.options);
  coversKey(F.MAINTENANCE_TICKETS, "status", C.MaintenanceTicketStatusSchema.options);
  coversKey(F2.MAINTENANCE_AI_TRIAGES, "decision", C.MaintenanceTriageDecisionSchema.options);
  coversKey(L.LAB_SAFETY_LOG_ENTRIES, "kind", C.LabSafetyLogKindSchema.options);
  covers(
    L.LAB_SAFETY_LOG_ENTRIES.flatMap((row) => (row.unit === null ? [] : [row.unit])),
    C.LabSafetyUnitSchema.options,
  );
  covers(
    L.LAB_RISK_CHECKS.flatMap((row) => row.items.map((item) => item.result)),
    C.LabRiskItemResultSchema.options,
  );
  coversKey(L.LAB_RISK_CHECKS, "outcome", C.LabRiskOutcomeSchema.options);
  coversKey(L.EQUIPMENT_CALIBRATIONS, "kind", C.EquipmentCalibrationKindSchema.options);
  coversKey(L.EQUIPMENT_CALIBRATIONS, "result", C.EquipmentCalibrationResultSchema.options);
  coversKey(L2.PRACTICAL_COMPETENCIES, "kind", C.PracticalKindSchema.options);
  coversKey(L2.PRACTICAL_LOG_ENTRIES, "status", ["submitted", "signed_off", "rejected"]);
});

it("links bookings, tickets, plans and AI triages within each tenant with no overlap", () => {
  unique(F.MAINTENANCE_TICKETS.map((row) => row.clientId));
  const confirmedByRoom = new Map<string, C.FacilityBooking[]>();
  for (const row of F.FACILITY_BOOKINGS) {
    ref(ROOMS, row.roomId, row.tenantId);
    ref(PEOPLE, row.bookedByPersonId, row.tenantId);
    staffRef(row.decidedByStaffProfileId, row.tenantId);
    datesInYear(row.tenantId, row.startsAt, row.endsAt, row.decidedAt);
    if (row.status === "confirmed") {
      const list = confirmedByRoom.get(row.roomId) ?? [];
      list.push(row);
      confirmedByRoom.set(row.roomId, list);
    }
  }
  expect([...confirmedByRoom.values()].some((list) => list.length > 1)).toBe(true);
  for (const list of confirmedByRoom.values()) {
    const ordered = [...list].sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt));
    for (let i = 1; i < ordered.length; i++) {
      expect(Date.parse(ordered[i]!.startsAt)).toBeGreaterThanOrEqual(
        Date.parse(ordered[i - 1]!.endsAt),
      );
    }
  }

  for (const ticket of F.MAINTENANCE_TICKETS) {
    ref(INSTITUTIONS, ticket.institutionId, ticket.tenantId);
    if (ticket.roomId) {
      expect(ref(ROOMS, ticket.roomId, ticket.tenantId).institutionId).toBe(ticket.institutionId);
    }
    if (ticket.assetId) {
      expect(ref(ASSETS, ticket.assetId, ticket.tenantId).institutionId).toBe(ticket.institutionId);
    }
    ref(PEOPLE, ticket.reportedByPersonId, ticket.tenantId);
    staffRef(ticket.assignedToStaffProfileId, ticket.tenantId);
    ticket.photoFileIds.forEach(opaqueFileId);
    datesInYear(ticket.tenantId, ticket.reportedAt, ticket.resolvedAt);
  }

  expect(F2.MAINTENANCE_PLANS.some((row) => row.assetId !== null)).toBe(true);
  expect(F2.MAINTENANCE_PLANS.some((row) => row.roomId !== null)).toBe(true);
  for (const plan of F2.MAINTENANCE_PLANS) {
    if (plan.assetId) ref(ASSETS, plan.assetId, plan.tenantId);
    if (plan.roomId) ref(ROOMS, plan.roomId, plan.tenantId);
    staffRef(plan.assignedToStaffProfileId, plan.tenantId);
    datesInYear(plan.tenantId, plan.lastDoneOn, plan.nextDueOn);
  }

  const personNames = PEOPLE.map((person) => person.legalName.toLowerCase());
  for (const triage of F2.MAINTENANCE_AI_TRIAGES) {
    const ticket = ref(F.MAINTENANCE_TICKETS, triage.ticketId, triage.tenantId);
    expect(Date.parse(triage.createdAt)).toBeGreaterThanOrEqual(Date.parse(ticket.reportedAt));
    staffRef(triage.decidedByStaffProfileId, triage.tenantId);
    datesInYear(triage.tenantId, triage.createdAt, triage.decidedAt);
    const reasonText = triage.reasons.join(" ").toLowerCase();
    for (const name of personNames) {
      expect(reasonText).not.toContain(name);
    }
  }
});

it("links lab safety, risk checks, calibrations and practical sign-offs per tenant", () => {
  unique(L.LAB_SAFETY_LOG_ENTRIES.map((row) => row.clientId));
  unique(L2.PRACTICAL_LOG_ENTRIES.map((row) => row.clientId));
  for (const entry of L.LAB_SAFETY_LOG_ENTRIES) {
    ref(INSTITUTIONS, entry.institutionId, entry.tenantId);
    const room = ref(ROOMS, entry.roomId, entry.tenantId);
    expect(room.institutionId).toBe(entry.institutionId);
    if (entry.stockItemId) ref(STOCK_ITEMS, entry.stockItemId, entry.tenantId);
    staffRef(entry.loggedByStaffProfileId, entry.tenantId);
    datesInYear(entry.tenantId, entry.occurredAt, entry.createdAt);
  }
  for (const check of L.LAB_RISK_CHECKS) {
    ref(ROOMS, check.roomId, check.tenantId);
    staffRef(check.checkedByStaffProfileId, check.tenantId);
    datesInYear(check.tenantId, check.checkedAt, check.createdAt);
  }
  for (const cal of L.EQUIPMENT_CALIBRATIONS) {
    ref(ASSETS, cal.assetId, cal.tenantId);
    opaqueFileId(cal.certificateFileId);
    staffRef(cal.recordedByStaffProfileId, cal.tenantId);
    datesInYear(cal.tenantId, cal.performedOn, cal.validUntil);
  }
  for (const comp of L2.PRACTICAL_COMPETENCIES) {
    ref(INSTITUTIONS, comp.institutionId, comp.tenantId);
  }
  for (const entry of L2.PRACTICAL_LOG_ENTRIES) {
    ref(L2.PRACTICAL_COMPETENCIES, entry.competencyId, entry.tenantId);
    const learner = ref(LEARNERS, entry.learnerId, entry.tenantId);
    ref(PEOPLE, learner.personId, entry.tenantId);
    if (entry.assetId) ref(ASSETS, entry.assetId, entry.tenantId);
    staffRef(entry.supervisorStaffProfileId, entry.tenantId);
    entry.evidenceFileIds.forEach(opaqueFileId);
    datesInYear(entry.tenantId, entry.startedAt, entry.endedAt, entry.decidedAt);
  }

  unique(L2.PRACTICAL_PROGRESS.map((row) => `${row.competencyId}:${row.learnerId}`));
  expect(L2.PRACTICAL_PROGRESS.some((row) => row.complete)).toBe(true);
  expect(L2.PRACTICAL_PROGRESS.some((row) => !row.complete)).toBe(true);
  for (const progress of L2.PRACTICAL_PROGRESS) {
    const comp = L2.PRACTICAL_COMPETENCIES.find((item) => item.id === progress.competencyId);
    expect(comp).toBeDefined();
    if (!comp) continue;
    ref(LEARNERS, progress.learnerId, comp.tenantId);
    const signed = L2.PRACTICAL_LOG_ENTRIES.filter(
      (entry) =>
        entry.competencyId === progress.competencyId &&
        entry.learnerId === progress.learnerId &&
        entry.status === "signed_off",
    );
    const hours = signed.reduce(
      (sum, entry) => sum + (Date.parse(entry.endedAt) - Date.parse(entry.startedAt)) / 3_600_000,
      0,
    );
    expect(progress).toMatchObject({
      requiredSignoffs: comp.requiredSignoffs,
      requiredHours: comp.requiredHours,
      signedOffCount: signed.length,
      signedOffHours: hours,
    });
  }
});
