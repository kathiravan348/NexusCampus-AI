import {
  CrisisLogEntrySchema,
  EmergencyAiDecisionSchema,
  EmergencyAiDraftSchema,
  EmergencyBroadcastSchema,
  EmergencyEventSchema,
  EmergencyModeSchema,
  EmergencyStatusSchema,
  MusterEntrySchema,
  MusterPersonKindSchema,
  ReunificationSchema,
  UtcDateTimeSchema,
  pageSchema,
  type BroadcastAudience,
  type MusterEntry,
} from "@nexus/contracts";
import { ApiFailure, ofTenant, type Viewer } from "../context";
import { mockDb } from "../db";
import { found, get, list, ok, param } from "./route";

/**
 * M85 emergency, safety & crisis read handlers (NEX-516, D192 rules 1 and 2). Muster marks and releases (minors)
 * need `m85.muster.record`; the crisis log needs `m85.emergency.manage`. Guardians and learners see events and the
 * broadcasts sent to them. Errors never echo crisis text or learner ids.
 */

const READ = { module: "M85", permission: "m85.emergency.read" } as const;
const MUSTER = { module: "M85", permission: "m85.muster.record" } as const;
const MANAGE = { module: "M85", permission: "m85.emergency.manage" } as const;
const DRAFTS = {
  module: "M85",
  permission: ["m85.emergency.manage", "m85.broadcast.send"],
} as const;

type Row = { readonly id: string; readonly tenantId: string };
type Window = { from: number | null; to: number | null };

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

const byTime =
  <T>(time: (row: T) => string) =>
  (a: T, b: T) =>
    Date.parse(time(a)) - Date.parse(time(b));

function flag(url: URL, key: string): boolean {
  const value = param(url, key);
  if (value === null || value === "false") return false;
  if (value === "true") return true;
  throw new ApiFailure("invalid_request", [{ path: key, message: "Must be true or false" }]);
}

const AUDIENCE: Readonly<Record<string, BroadcastAudience>> = {
  staff: "staff",
  guardian: "guardians",
  learner: "learners",
};

/** Audiences the viewer belongs to in the tenant; `null` = every audience (people who run the muster). */
function audiencesOf(viewer: Viewer): ReadonlySet<BroadcastAudience> | null {
  if (viewer.permissions.has("m85.muster.record")) return null;
  const kinds = mockDb.roleProfiles
    .filter((p) => p.tenantId === viewer.tenantId && p.personId === viewer.personId)
    .flatMap((p) => (AUDIENCE[p.kind] ? [AUDIENCE[p.kind]!] : []));
  return new Set(kinds);
}

/** The newest mark per person and event (append-only roll: the latest entry wins). */
function latestMarks(rows: readonly MusterEntry[]): MusterEntry[] {
  const newest = new Map<string, MusterEntry>();
  for (const row of rows) {
    const key = `${row.eventId}|${row.personKind}|${row.personRefId}`;
    const seen = newest.get(key);
    if (!seen || Date.parse(row.at) > Date.parse(seen.at)) newest.set(key, row);
  }
  return rows.filter(
    (row) => newest.get(`${row.eventId}|${row.personKind}|${row.personRefId}`) === row,
  );
}

export const m85Handlers = [
  get("/emergency-events", READ, (ctx) => {
    const status = oneOf(ctx.url, "status", EmergencyStatusSchema);
    const mode = oneOf(ctx.url, "mode", EmergencyModeSchema);
    const span = window(ctx.url);
    const rows = ofTenant(mockDb.emergencyEvents, ctx.viewer.tenantId)
      .filter(
        (row) =>
          (status === null || row.status === status) &&
          (mode === null || row.mode === mode) &&
          inWindow(row.startedAt, span),
      )
      .sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt));
    return list(ctx, rows, pageSchema(EmergencyEventSchema));
  }),
  get("/emergency-events/:id", READ, (ctx) => {
    const row = found(
      ofTenant(mockDb.emergencyEvents, ctx.viewer.tenantId).find((r) => r.id === ctx.params["id"]),
    );
    return ok(EmergencyEventSchema, row);
  }),
  get("/emergency-broadcasts", READ, (ctx) => {
    const tenantId = ctx.viewer.tenantId;
    const eventId = ownId(mockDb.emergencyEvents, tenantId, ctx.url, "eventId");
    const audiences = audiencesOf(ctx.viewer);
    const rows = ofTenant(mockDb.emergencyBroadcasts, tenantId)
      .filter(
        (row) =>
          (eventId === null || row.eventId === eventId) &&
          (audiences === null || row.audiences.some((a) => audiences.has(a))),
      )
      .sort(byTime((row) => row.sentAt));
    return list(ctx, rows, pageSchema(EmergencyBroadcastSchema));
  }),
  get("/muster-entries", MUSTER, (ctx) => {
    const tenantId = ctx.viewer.tenantId;
    const eventId = ownId(mockDb.emergencyEvents, tenantId, ctx.url, "eventId");
    const personKind = oneOf(ctx.url, "personKind", MusterPersonKindSchema);
    const latest = flag(ctx.url, "latest");
    const own = ofTenant(mockDb.musterEntries, tenantId);
    const rows = (latest ? latestMarks(own) : own)
      .filter(
        (row) =>
          (eventId === null || row.eventId === eventId) &&
          (personKind === null || row.personKind === personKind),
      )
      .sort(byTime((row) => row.at));
    return list(ctx, rows, pageSchema(MusterEntrySchema));
  }),
  get("/reunifications", MUSTER, (ctx) => {
    const tenantId = ctx.viewer.tenantId;
    const eventId = ownId(mockDb.emergencyEvents, tenantId, ctx.url, "eventId");
    const learnerId = ownId(mockDb.learners, tenantId, ctx.url, "learnerId");
    const rows = ofTenant(mockDb.reunifications, tenantId)
      .filter(
        (row) =>
          (eventId === null || row.eventId === eventId) &&
          (learnerId === null || row.learnerId === learnerId),
      )
      .sort(byTime((row) => row.releasedAt));
    return list(ctx, rows, pageSchema(ReunificationSchema));
  }),
  get("/crisis-log", MANAGE, (ctx) => {
    const tenantId = ctx.viewer.tenantId;
    const eventId = ownId(mockDb.emergencyEvents, tenantId, ctx.url, "eventId");
    const rows = ofTenant(mockDb.crisisLogEntries, tenantId)
      .filter((row) => eventId === null || row.eventId === eventId)
      .sort(byTime((row) => row.at));
    return list(ctx, rows, pageSchema(CrisisLogEntrySchema));
  }),
  get("/emergency-ai-drafts", DRAFTS, (ctx) => {
    const tenantId = ctx.viewer.tenantId;
    const eventId = ownId(mockDb.emergencyEvents, tenantId, ctx.url, "eventId");
    const decision = oneOf(ctx.url, "decision", EmergencyAiDecisionSchema);
    const rows = ofTenant(mockDb.emergencyAiDrafts, tenantId).filter(
      (row) =>
        (eventId === null || row.eventId === eventId) &&
        (decision === null || row.decision === decision),
    );
    return list(ctx, rows, pageSchema(EmergencyAiDraftSchema));
  }),
  get("/emergency-ai-drafts/:id", DRAFTS, (ctx) => {
    const row = found(
      ofTenant(mockDb.emergencyAiDrafts, ctx.viewer.tenantId).find(
        (r) => r.id === ctx.params["id"],
      ),
    );
    return ok(EmergencyAiDraftSchema, row);
  }),
];
