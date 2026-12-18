import {
  BehaviourIncidentSchema,
  BehaviourKindSchema,
  BehaviourPointSchema,
  BehaviourSeveritySchema,
  CounsellingSessionSchema,
  RiskDecisionSchema,
  RiskSignalLevelSchema,
  RiskSignalSchema,
  SafeguardingCaseSchema,
  SafeguardingChronologyEntrySchema,
  SafeguardingLevelSchema,
  SafeguardingStatusSchema,
  pageSchema,
} from "@nexus/contracts";
import { ApiFailure, ofTenant, tenantDate } from "../context";
import { mockDb } from "../db";
import { found, get, list, ok, param, type RouteContext } from "./route";
import { appendAudit } from "./write";
import { riskSetting } from "./m62-case-writes";

/**
 * M62 wellbeing, behaviour & safeguarding read handlers (NEX-552, D192 rule 2, D199, V-2). Each route names one
 * restricted permission (no system role but owner and admin holds an M62 read grant), and every successful read
 * leaves an audit event that carries ids only, never narrative, notes or chronology text. Risk signals exist only
 * for a tenant that switched them on (D199); others get an empty page. Errors never echo sealed text.
 */

const BEHAVIOUR = { module: "M62", permission: "m62.behaviour.read" } as const;
const COUNSELLING = { module: "M62", permission: "m62.counselling.manage" } as const;
const SAFEGUARDING = { module: "M62", permission: "m62.safeguarding.manage" } as const;

type Row = { readonly id: string; readonly tenantId: string };

/** Sends `response` after appending one sensitive-read audit event (no values, E-3). */
async function audited(
  ctx: RouteContext,
  targetType: string,
  targetId: string | null,
  response: Response,
): Promise<Response> {
  await appendAudit(ctx.viewer, {
    module: "M62",
    action: "m62.wellbeing.read",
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

const newestFirst =
  <T>(time: (row: T) => string) =>
  (a: T, b: T) =>
    Date.parse(time(b)) - Date.parse(time(a));

const learnerOf = (ctx: RouteContext) =>
  ownId(mockDb.learners, ctx.viewer.tenantId, ctx.url, "learnerId");

const caseOf = (ctx: RouteContext) =>
  found(
    ofTenant(mockDb.safeguardingCases, ctx.viewer.tenantId).find((r) => r.id === ctx.params["id"]),
  );

export const m62Handlers = [
  get(
    "/behaviour-points",
    { module: "M62", permission: ["m62.behaviour.read", "m62.behaviour.record"] },
    (ctx) => {
      const { tenantId, personId, permissions } = ctx.viewer;
      const fullRead = permissions.has("m62.behaviour.read");
      const today = tenantDate(tenantId, new Date());
      const staff = mockDb.roleProfiles.find(
        (row) =>
          row.tenantId === tenantId &&
          row.personId === personId &&
          row.kind === "staff" &&
          row.status === "active" &&
          row.effectiveFrom <= today &&
          (row.effectiveTo === null || row.effectiveTo >= today),
      );
      if (!fullRead && !staff) throw new ApiFailure("forbidden");
      const learnerId = learnerOf(ctx);
      const kind = oneOf(ctx.url, "kind", BehaviourKindSchema);
      const rows = ofTenant(mockDb.behaviourPoints, ctx.viewer.tenantId)
        .filter(
          (row) =>
            (fullRead || row.awardedByStaffProfileId === staff?.id) &&
            (learnerId === null || row.learnerId === learnerId) &&
            (kind === null || row.kind === kind),
        )
        .sort(newestFirst((row) => row.awardedAt));
      return audited(
        ctx,
        "behaviourPoint",
        null,
        list(ctx, rows, pageSchema(BehaviourPointSchema)),
      );
    },
  ),
  get("/behaviour-incidents", BEHAVIOUR, (ctx) => {
    const learnerId = learnerOf(ctx);
    const severity = oneOf(ctx.url, "severity", BehaviourSeveritySchema);
    const rows = ofTenant(mockDb.behaviourIncidents, ctx.viewer.tenantId)
      .filter(
        (row) =>
          (learnerId === null || row.learnerIds.includes(learnerId)) &&
          (severity === null || row.severity === severity),
      )
      .sort(newestFirst((row) => row.occurredAt));
    return audited(
      ctx,
      "behaviourIncident",
      null,
      list(ctx, rows, pageSchema(BehaviourIncidentSchema)),
    );
  }),
  get("/behaviour-incidents/:id", BEHAVIOUR, (ctx) => {
    const row = found(
      ofTenant(mockDb.behaviourIncidents, ctx.viewer.tenantId).find(
        (r) => r.id === ctx.params["id"],
      ),
    );
    return audited(ctx, "behaviourIncident", row.id, ok(BehaviourIncidentSchema, row));
  }),
  get("/counselling-sessions", COUNSELLING, (ctx) => {
    const learnerId = learnerOf(ctx);
    const rows = ofTenant(mockDb.counsellingSessions, ctx.viewer.tenantId)
      .filter((row) => learnerId === null || row.learnerId === learnerId)
      .sort(newestFirst((row) => row.startsAt));
    return audited(
      ctx,
      "counsellingSession",
      null,
      list(ctx, rows, pageSchema(CounsellingSessionSchema)),
    );
  }),
  get("/safeguarding-cases", SAFEGUARDING, (ctx) => {
    const learnerId = learnerOf(ctx);
    const status = oneOf(ctx.url, "status", SafeguardingStatusSchema);
    const level = oneOf(ctx.url, "level", SafeguardingLevelSchema);
    const rows = ofTenant(mockDb.safeguardingCases, ctx.viewer.tenantId)
      .filter(
        (row) =>
          (learnerId === null || row.learnerId === learnerId) &&
          (status === null || row.status === status) &&
          (level === null || row.level === level),
      )
      .sort(newestFirst((row) => row.openedAt));
    return audited(
      ctx,
      "safeguardingCase",
      null,
      list(ctx, rows, pageSchema(SafeguardingCaseSchema)),
    );
  }),
  get("/safeguarding-cases/:id", SAFEGUARDING, (ctx) => {
    const row = caseOf(ctx);
    return audited(ctx, "safeguardingCase", row.id, ok(SafeguardingCaseSchema, row));
  }),
  get("/safeguarding-cases/:id/chronology", SAFEGUARDING, (ctx) => {
    const safeguardingCase = caseOf(ctx);
    const rows = ofTenant(mockDb.safeguardingChronology, ctx.viewer.tenantId)
      .filter((row) => row.caseId === safeguardingCase.id)
      .sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
    return audited(
      ctx,
      "safeguardingChronology",
      safeguardingCase.id,
      list(ctx, rows, pageSchema(SafeguardingChronologyEntrySchema)),
    );
  }),
  get("/risk-signals", SAFEGUARDING, (ctx) => {
    const decision = oneOf(ctx.url, "decision", RiskDecisionSchema);
    const level = oneOf(ctx.url, "level", RiskSignalLevelSchema);
    const enabled = riskSetting(ctx.viewer.tenantId).enabled;
    const rows = ofTenant(mockDb.riskSignals, ctx.viewer.tenantId)
      .filter(
        (row) =>
          enabled &&
          (decision === null || row.decision === decision) &&
          (level === null || row.level === level),
      )
      .sort(newestFirst((row) => row.createdAt));
    return audited(ctx, "riskSignal", null, list(ctx, rows, pageSchema(RiskSignalSchema)));
  }),
];
