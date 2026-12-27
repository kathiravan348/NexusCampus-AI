import {
  GateLogEntrySchema,
  GateRestrictionSchema,
  GateSubjectKindSchema,
  UtcDateTimeSchema,
  VisitorPassSchema,
  VisitorPassStatusSchema,
  pageSchema,
} from "@nexus/contracts";
import { ApiFailure, ofTenant, type Viewer, tenantDate } from "../context";
import { mockDb } from "../db";
import { campusesWithin, learnersWithin } from "./m61Places";
import { found, get, list, ok, param, sorted, newest, namedIn } from "./route";

/**
 * M60 visitors & gate read handlers (NEX-515, D192 rules 1 and 5). The gate log holds learners' movements, so it
 * needs `m60.gate.record`; teachers see passes and restrictions only. Errors never echo names, phones or notes.
 */

const VISITOR = { module: "M60", permission: "m60.visitor.read" } as const;
const GATE = { module: "M60", permission: "m60.gate.record" } as const;
const RESTRICTION = {
  module: "M60",
  permission: ["m60.gate.record", "m60.pickup.verify"],
} as const;

/** A filter id that must belong to the viewer's tenant: another tenant's (or an unknown) id → 404. */
function ownId(ids: ReadonlySet<string>, url: URL, key: string): string | null {
  const id = param(url, key);
  if (id !== null && !ids.has(id)) throw new ApiFailure("not_found");
  return id;
}

/** Passes and gate entries follow the campus, restrictions the learner, as the backend's `m60/places.py` (NEX-882). */
function passesOf(viewer: Viewer) {
  const campuses = campusesWithin(viewer, VISITOR.permission);
  return ofTenant(mockDb.visitorPasses, viewer.tenantId).filter((row) =>
    campuses.has(row.campusId),
  );
}

function entriesOf(viewer: Viewer) {
  const campuses = campusesWithin(viewer, GATE.permission);
  return ofTenant(mockDb.gateLogEntries, viewer.tenantId).filter((row) =>
    campuses.has(row.campusId),
  );
}

function restrictionsOf(viewer: Viewer) {
  const learners = learnersWithin(viewer, ...RESTRICTION.permission);
  return ofTenant(mockDb.gateRestrictions, viewer.tenantId).filter(
    (row) => row.learnerId === null || learners.has(row.learnerId),
  );
}

function oneOf<T extends string>(
  url: URL,
  key: string,
  schema: { safeParse(v: unknown): { success: boolean; data?: T } },
): T | null {
  const value = param(url, key);
  if (value === null) return null;
  const parsed = schema.safeParse(value);
  if (!parsed.success)
    throw new ApiFailure("invalid_request", [{ path: key, message: "Unknown value" }]);
  return parsed.data as T;
}

/** `from` / `to` as UTC instants; `to` before `from` → 400. */
function window(url: URL): { from: number | null; to: number | null } {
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
  const from = read("from");
  const to = read("to");
  if (from !== null && to !== null && from > to) {
    throw new ApiFailure("invalid_request", [{ path: "to", message: "must not be before from" }]);
  }
  return { from, to };
}

const inWindow = (value: string, { from, to }: { from: number | null; to: number | null }) => {
  const ms = Date.parse(value);
  return (from === null || ms >= from) && (to === null || ms <= to);
};

function activeOnly(url: URL): boolean {
  const value = param(url, "active");
  if (value === null || value === "false") return false;
  if (value === "true") return true;
  throw new ApiFailure("invalid_request", [{ path: "active", message: "Must be true or false" }]);
}

export const m60Handlers = [
  get("/visitor-passes", VISITOR, (ctx) => {
    const status = oneOf(ctx.url, "status", VisitorPassStatusSchema);
    const campusId = ownId(campusesWithin(ctx.viewer, VISITOR.permission), ctx.url, "campusId");
    const span = window(ctx.url);
    const rows = passesOf(ctx.viewer).filter(
      (row) =>
        (status === null || row.status === status) &&
        (campusId === null || row.campusId === campusId) &&
        inWindow(row.expectedFrom, span),
    );
    return list(
      ctx,
      sorted(
        rows.filter(namedIn(ctx.url)),
        newest((row) => row.expectedFrom),
      ),
      pageSchema(VisitorPassSchema),
    );
  }),
  get("/visitor-passes/:id", VISITOR, (ctx) => {
    const row = found(passesOf(ctx.viewer).find((r) => r.id === ctx.params["id"]));
    return ok(VisitorPassSchema, row);
  }),
  get("/gate-log", GATE, (ctx) => {
    const own = entriesOf(ctx.viewer);
    const campusId = ownId(campusesWithin(ctx.viewer, GATE.permission), ctx.url, "campusId");
    const gateId = ownId(new Set(own.map((row) => row.gateId)), ctx.url, "gateId");
    const subjectKind = oneOf(ctx.url, "subjectKind", GateSubjectKindSchema);
    const span = window(ctx.url);
    const rows = own
      .filter(
        (row) =>
          (campusId === null || row.campusId === campusId) &&
          (gateId === null || row.gateId === gateId) &&
          (subjectKind === null || row.subjectKind === subjectKind) &&
          inWindow(row.at, span),
      )
      .sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
    return list(ctx, rows, pageSchema(GateLogEntrySchema));
  }),
  get("/gate-log/:id", GATE, (ctx) => {
    const row = found(entriesOf(ctx.viewer).find((r) => r.id === ctx.params["id"]));
    return ok(GateLogEntrySchema, row);
  }),
  get("/gate-restrictions", RESTRICTION, (ctx) => {
    const learnerId = ownId(
      learnersWithin(ctx.viewer, ...RESTRICTION.permission),
      ctx.url,
      "learnerId",
    );
    const active = activeOnly(ctx.url);
    const today = tenantDate(ctx.viewer.tenantId);
    const rows = restrictionsOf(ctx.viewer).filter(
      (row) =>
        (learnerId === null || row.learnerId === learnerId) &&
        (!active || row.activeTo === null || row.activeTo >= today),
    );
    return list(
      ctx,
      sorted(
        rows,
        newest((row) => row.activeFrom),
      ),
      pageSchema(GateRestrictionSchema),
    );
  }),
  get("/gate-restrictions/:id", RESTRICTION, (ctx) => {
    const row = found(restrictionsOf(ctx.viewer).find((r) => r.id === ctx.params["id"]));
    return ok(GateRestrictionSchema, row);
  }),
];
