import {
  FitnessRecordSchema,
  FixtureSchema,
  FixtureStatusSchema,
  IdSchema,
  IsoDateSchema,
  MatchContributionSchema,
  SportTeamSchema,
  TrainingAttendanceSchema,
  TrainingSessionSchema,
  pageSchema,
} from "@nexus/contracts";
import { ApiFailure, ofTenant, tenantDate, type Viewer } from "../context";
import { mockDb } from "../db";
import { ownLearnerIds } from "./m37";
import { found, get, list } from "./route";

const READ = { module: "M65", permission: "m65.sports.read" } as const;
const FITNESS = { module: "M65", permission: "m65.fitness.record" } as const;

const canManage = (viewer: Viewer) => viewer.permissions.has("m65.sports.manage");

export function coachedTeamIds(viewer: Viewer): Set<string> {
  const today = tenantDate(viewer.tenantId);
  const staff = ofTenant(mockDb.roleProfiles, viewer.tenantId).find(
    (row) =>
      row.personId === viewer.personId &&
      row.kind === "staff" &&
      row.status === "active" &&
      row.effectiveFrom <= today &&
      (row.effectiveTo === null || row.effectiveTo >= today),
  );
  if (!staff) return new Set();
  return new Set(
    ofTenant(mockDb.sportTeams, viewer.tenantId)
      .filter((row) => row.coachStaffProfileIds.includes(staff.id))
      .map((row) => row.id),
  );
}

function sessionTeamIds(viewer: Viewer): Set<string> {
  const teams = ofTenant(mockDb.sportTeams, viewer.tenantId);
  if (canManage(viewer)) return new Set(teams.map((row) => row.id));
  const coached = coachedTeamIds(viewer);
  const own = ownLearnerIds(viewer);
  return new Set(
    teams
      .filter((row) => coached.has(row.id) || row.squad.some((member) => own.has(member.learnerId)))
      .map((row) => row.id),
  );
}

function invalidFilter(path: string): never {
  throw new ApiFailure("invalid_request", [{ path, message: "Invalid filter value" }]);
}

function filterValue<T>(
  url: URL,
  key: string,
  schema: { safeParse(value: unknown): { success: true; data: T } | { success: false } },
): T | null {
  const value = url.searchParams.get(key)?.trim() ?? null;
  if (value === null) return null;
  const parsed = schema.safeParse(value);
  if (!parsed.success) invalidFilter(key);
  return parsed.data;
}

function activeFilter(url: URL): boolean | null {
  const value = url.searchParams.get("active")?.trim() ?? null;
  if (value === null) return null;
  if (value !== "true" && value !== "false") invalidFilter("active");
  return value === "true";
}

export const m65Handlers = [
  get("/sport-teams", READ, (ctx) => {
    const active = activeFilter(ctx.url);
    const manage = canManage(ctx.viewer);
    const coached = coachedTeamIds(ctx.viewer);
    const own = ownLearnerIds(ctx.viewer);
    const rows = ofTenant(mockDb.sportTeams, ctx.viewer.tenantId)
      .filter((row) => (manage || row.active) && (active === null || row.active === active))
      .map((row) =>
        manage || coached.has(row.id)
          ? row
          : { ...row, squad: row.squad.filter((member) => own.has(member.learnerId)) },
      )
      .sort((a, b) => a.name.localeCompare(b.name));
    return list(ctx, rows, pageSchema(SportTeamSchema));
  }),
  get("/sport-fixtures", READ, (ctx) => {
    const teamId = filterValue(ctx.url, "teamId", IdSchema);
    const status = filterValue(ctx.url, "status", FixtureStatusSchema);
    const from = filterValue(ctx.url, "from", IsoDateSchema);
    const to = filterValue(ctx.url, "to", IsoDateSchema);
    const rows = ofTenant(mockDb.sportFixtures, ctx.viewer.tenantId)
      .filter((row) => {
        const date = tenantDate(ctx.viewer.tenantId, row.startsAt);
        return (
          (teamId === null || row.teamId === teamId) &&
          (status === null || row.status === status) &&
          (from === null || date >= from) &&
          (to === null || date <= to)
        );
      })
      .sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt));
    return list(ctx, rows, pageSchema(FixtureSchema));
  }),
  get("/match-contributions", READ, (ctx) => {
    const fixtureId = filterValue(ctx.url, "fixtureId", IdSchema);
    const manage = canManage(ctx.viewer);
    const coached = coachedTeamIds(ctx.viewer);
    const own = ownLearnerIds(ctx.viewer);
    const coachedFixtures = new Set(
      ofTenant(mockDb.sportFixtures, ctx.viewer.tenantId)
        .filter((row) => coached.has(row.teamId))
        .map((row) => row.id),
    );
    const rows = ofTenant(mockDb.matchContributions, ctx.viewer.tenantId).filter(
      (row) =>
        (fixtureId === null || row.fixtureId === fixtureId) &&
        (manage || coachedFixtures.has(row.fixtureId) || own.has(row.learnerId)),
    );
    return list(ctx, rows, pageSchema(MatchContributionSchema));
  }),
  get("/training-sessions", READ, (ctx) => {
    const teamId = filterValue(ctx.url, "teamId", IdSchema);
    const from = filterValue(ctx.url, "from", IsoDateSchema);
    const to = filterValue(ctx.url, "to", IsoDateSchema);
    const teams = sessionTeamIds(ctx.viewer);
    const rows = ofTenant(mockDb.trainingSessions, ctx.viewer.tenantId)
      .filter((row) => {
        const date = tenantDate(ctx.viewer.tenantId, row.startsAt);
        return (
          teams.has(row.teamId) &&
          (teamId === null || row.teamId === teamId) &&
          (from === null || date >= from) &&
          (to === null || date <= to)
        );
      })
      .sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt));
    return list(ctx, rows, pageSchema(TrainingSessionSchema));
  }),
  get("/training-attendance", READ, (ctx) => {
    const sessionId = filterValue(ctx.url, "sessionId", IdSchema);
    if (sessionId === null) invalidFilter("sessionId");
    const teams = sessionTeamIds(ctx.viewer);
    const session = found(
      ofTenant(mockDb.trainingSessions, ctx.viewer.tenantId).find(
        (row) => row.id === sessionId && teams.has(row.teamId),
      ),
    );
    const full = canManage(ctx.viewer) || coachedTeamIds(ctx.viewer).has(session.teamId);
    const own = ownLearnerIds(ctx.viewer);
    const rows = ofTenant(mockDb.trainingAttendance, ctx.viewer.tenantId)
      .filter((row) => row.sessionId === session.id && (full || own.has(row.learnerId)))
      .sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
    return list(ctx, rows, pageSchema(TrainingAttendanceSchema));
  }),
  get("/fitness-records", FITNESS, (ctx) => {
    const learnerId = filterValue(ctx.url, "learnerId", IdSchema);
    const rows = ofTenant(mockDb.fitnessRecords, ctx.viewer.tenantId)
      .filter((row) => learnerId === null || row.learnerId === learnerId)
      .sort((a, b) => b.testedOn.localeCompare(a.testedOn));
    return list(ctx, rows, pageSchema(FitnessRecordSchema));
  }),
];
