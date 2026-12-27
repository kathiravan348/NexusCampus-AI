import {
  AllergySchema,
  AllergySeveritySchema,
  ClinicVisitSchema,
  HealthIncidentSchema,
  ImmunisationSchema,
  InjuryLevelSchema,
  MedicationAdministrationSchema,
  MedicationOrderSchema,
  PatientKindSchema,
  UtcDateTimeSchema,
  pageSchema,
} from "@nexus/contracts";
import { ApiFailure, ofTenant, tenantDate } from "../context";
import { mockDb } from "../db";
import { healthPlaces, learnersWithin } from "./m61Places";
import { found, get, list, ok, param, type RouteContext, sorted, newest } from "./route";
import { appendAudit } from "./write";

/**
 * M61 health centre read handlers (NEX-517, D192 rule 2, V-2). Only the restricted M61 permissions read these rows
 * (no system role but owner and admin holds one), and every successful read leaves an audit event that carries ids
 * only, never health text. Errors never echo clinical text.
 */

const HEALTH = { module: "M61", permission: "m61.health.read" } as const;
const MEDICATION = {
  module: "M61",
  permission: ["m61.health.read", "m61.medication.administer"],
} as const;

type Row = { readonly id: string; readonly tenantId: string };
type Window = { from: number | null; to: number | null };

/** Sends `response` after appending one sensitive-read audit event (no values, E-3). */
async function audited(
  ctx: RouteContext,
  targetType: string,
  targetId: string | null,
  response: Response,
): Promise<Response> {
  await appendAudit(ctx.viewer, {
    module: "M61",
    action: "m61.health.read",
    targetType,
    targetId,
    fields: [],
  });
  return response;
}

/** A filter id that must belong to the viewer's tenant: another tenant's (or an unknown) id → 404. */
function ownId(rows: readonly Row[], tenantId: string, url: URL, key: string): string | null {
  const id = param(url, key);
  if (id !== null && !ofTenant(rows, tenantId).some((row) => row.id === id)) {
    throw new ApiFailure("not_found");
  }
  return id;
}

function oneOf<T extends string>(
  url: URL,
  key: string,
  schema: { safeParse(v: unknown): { success: boolean; data?: T } },
): T | null {
  const value = param(url, key);
  if (value === null) return null;
  const parsed = schema.safeParse(value);
  if (!parsed.success) {
    throw new ApiFailure("invalid_request", [{ path: key, message: "Unknown value" }]);
  }
  return parsed.data as T;
}

function flag(url: URL, key: string): boolean {
  const value = param(url, key);
  if (value === null || value === "false") return false;
  if (value === "true") return true;
  throw new ApiFailure("invalid_request", [{ path: key, message: "Must be true or false" }]);
}

function window(url: URL): Window {
  const read = (key: "from" | "to") => {
    const value = param(url, key);
    if (value === null) return null;
    const parsed = UtcDateTimeSchema.safeParse(value);
    if (!parsed.success) {
      throw new ApiFailure("invalid_request", [
        { path: key, message: "Must be a UTC date-time, e.g. 2026-12-01T00:00:00Z" },
      ]);
    }
    return Date.parse(parsed.data);
  };
  const span = { from: read("from"), to: read("to") };
  if (span.from !== null && span.to !== null && span.from > span.to) {
    throw new ApiFailure("invalid_request", [{ path: "to", message: "must not be before from" }]);
  }
  return span;
}

const inWindow = (value: string, { from, to }: Window) => {
  const ms = Date.parse(value);
  return (from === null || ms >= from) && (to === null || ms <= to);
};

const newestFirst =
  <T>(time: (row: T) => string) =>
  (a: T, b: T) =>
    Date.parse(time(b)) - Date.parse(time(a));

/** The learners in reach and the learner filter: one outside the places of the right → 404. */
function learnersOf(ctx: RouteContext, ...rights: string[]) {
  const reach = learnersWithin(ctx.viewer, ...rights);
  const learnerId = param(ctx.url, "learnerId");
  if (learnerId !== null && !reach.has(learnerId)) throw new ApiFailure("not_found");
  return { reach, learnerId };
}

export const m61Handlers = [
  get("/clinic-visits", HEALTH, (ctx) => {
    const tenantId = ctx.viewer.tenantId;
    const campusId = ownId(mockDb.campuses, tenantId, ctx.url, "campusId");
    const patientKind = oneOf(ctx.url, "patientKind", PatientKindSchema);
    const open = flag(ctx.url, "open");
    const span = window(ctx.url);
    const places = healthPlaces(ctx.viewer, HEALTH.permission);
    const rows = ofTenant(mockDb.clinicVisits, tenantId)
      .filter(
        (row) =>
          places.visit(row) &&
          (campusId === null || row.campusId === campusId) &&
          (patientKind === null || row.patientKind === patientKind) &&
          (!open || row.leftAt === null) &&
          inWindow(row.arrivedAt, span),
      )
      .sort(newestFirst((row) => row.arrivedAt));
    return audited(ctx, "clinicVisit", null, list(ctx, rows, pageSchema(ClinicVisitSchema)));
  }),
  get("/clinic-visits/:id", HEALTH, (ctx) => {
    const row = found(
      ofTenant(mockDb.clinicVisits, ctx.viewer.tenantId).find(
        (r) => r.id === ctx.params["id"] && healthPlaces(ctx.viewer, HEALTH.permission).visit(r),
      ),
    );
    return audited(ctx, "clinicVisit", row.id, ok(ClinicVisitSchema, row));
  }),
  get("/allergies", HEALTH, (ctx) => {
    const { reach, learnerId } = learnersOf(ctx, HEALTH.permission);
    const severity = oneOf(ctx.url, "severity", AllergySeveritySchema);
    const rows = ofTenant(mockDb.allergies, ctx.viewer.tenantId).filter(
      (row) =>
        reach.has(row.learnerId) &&
        (learnerId === null || row.learnerId === learnerId) &&
        (severity === null || row.severity === severity),
    );
    return audited(
      ctx,
      "allergy",
      null,
      list(
        ctx,
        sorted(
          rows,
          newest((row) => row.createdAt),
        ),
        pageSchema(AllergySchema),
      ),
    );
  }),
  get("/immunisations", HEALTH, (ctx) => {
    const { reach, learnerId } = learnersOf(ctx, HEALTH.permission);
    const rows = ofTenant(mockDb.immunisations, ctx.viewer.tenantId).filter(
      (row) => reach.has(row.learnerId) && (learnerId === null || row.learnerId === learnerId),
    );
    return audited(
      ctx,
      "immunisation",
      null,
      list(
        ctx,
        sorted(
          rows,
          newest((row) => row.givenOn),
        ),
        pageSchema(ImmunisationSchema),
      ),
    );
  }),
  get("/health-incidents", HEALTH, (ctx) => {
    const tenantId = ctx.viewer.tenantId;
    const { learnerId } = learnersOf(ctx, HEALTH.permission);
    const places = healthPlaces(ctx.viewer, HEALTH.permission);
    const eventId = ownId(mockDb.emergencyEvents, tenantId, ctx.url, "emergencyEventId");
    const injury = oneOf(ctx.url, "injury", InjuryLevelSchema);
    const rows = ofTenant(mockDb.healthIncidents, tenantId)
      .filter(
        (row) =>
          (learnerId === null || row.learnerId === learnerId) &&
          places.incident(row) &&
          (eventId === null || row.emergencyEventId === eventId) &&
          (injury === null || row.injury === injury),
      )
      .sort(newestFirst((row) => row.occurredAt));
    return audited(ctx, "healthIncident", null, list(ctx, rows, pageSchema(HealthIncidentSchema)));
  }),
  get("/health-incidents/:id", HEALTH, (ctx) => {
    const row = found(
      ofTenant(mockDb.healthIncidents, ctx.viewer.tenantId).find(
        (r) => r.id === ctx.params["id"] && healthPlaces(ctx.viewer, HEALTH.permission).incident(r),
      ),
    );
    return audited(ctx, "healthIncident", row.id, ok(HealthIncidentSchema, row));
  }),
  get("/medication-orders", MEDICATION, (ctx) => {
    const { reach, learnerId } = learnersOf(ctx, ...MEDICATION.permission);
    const active = flag(ctx.url, "active");
    const today = tenantDate(ctx.viewer.tenantId);
    const rows = ofTenant(mockDb.medicationOrders, ctx.viewer.tenantId).filter(
      (row) =>
        reach.has(row.learnerId) &&
        (learnerId === null || row.learnerId === learnerId) &&
        (!active || row.endsOn === null || row.endsOn >= today),
    );
    return audited(
      ctx,
      "medicationOrder",
      null,
      list(
        ctx,
        sorted(
          rows,
          newest((row) => row.startsOn),
        ),
        pageSchema(MedicationOrderSchema),
      ),
    );
  }),
  get("/medication-administrations", MEDICATION, (ctx) => {
    const tenantId = ctx.viewer.tenantId;
    const reach = learnersWithin(ctx.viewer, ...MEDICATION.permission);
    const orders = mockDb.medicationOrders.filter((row) => reach.has(row.learnerId));
    const orderIds = new Set(orders.map((row) => row.id));
    const orderId = ownId(orders, tenantId, ctx.url, "orderId");
    const rows = ofTenant(mockDb.medicationAdministrations, tenantId)
      .filter((row) => orderIds.has(row.orderId) && (orderId === null || row.orderId === orderId))
      .sort((a, b) => Date.parse(b.givenAt) - Date.parse(a.givenAt));
    return audited(
      ctx,
      "medicationAdministration",
      null,
      list(ctx, rows, pageSchema(MedicationAdministrationSchema)),
    );
  }),
];
