import {
  CampusEventKindSchema,
  CampusEventSchema,
  CampusEventStatusSchema,
  ClubMembershipSchema,
  ClubSchema,
  EventPlanDecisionSchema,
  EventPlanDraftSchema,
  EventRegistrationSchema,
  HousePointSchema,
  HouseSchema,
  IdSchema,
  IsoDateSchema,
  RegistrationStatusSchema,
  pageSchema,
} from "@nexus/contracts";
import { ApiFailure, ofTenant, tenantDate, type Viewer } from "../context";
import { mockDb } from "../db";
import { ownLearnerIds } from "./m37";
import { get, list } from "./route";

const READ = { module: "M64", permission: "m64.events.read" } as const;
const MANAGE = { module: "M64", permission: "m64.events.manage" } as const;

const canManage = (viewer: Viewer) => viewer.permissions.has(MANAGE.permission);

export function staffProfileId(viewer: Viewer): string | null {
  const today = tenantDate(viewer.tenantId);
  return (
    ofTenant(mockDb.roleProfiles, viewer.tenantId).find(
      (row) =>
        row.personId === viewer.personId &&
        row.kind === "staff" &&
        row.status === "active" &&
        row.effectiveFrom <= today &&
        (row.effectiveTo === null || row.effectiveTo >= today),
    )?.id ?? null
  );
}

export function ledClubIds(viewer: Viewer): Set<string> {
  const staff = staffProfileId(viewer);
  if (staff === null) return new Set();
  return new Set(
    ofTenant(mockDb.clubs, viewer.tenantId)
      .filter((row) => row.leaderStaffProfileIds.includes(staff))
      .map((row) => row.id),
  );
}

function scopedMemberships(viewer: Viewer) {
  const rows = ofTenant(mockDb.clubMemberships, viewer.tenantId);
  if (canManage(viewer)) return rows;
  const clubs = ledClubIds(viewer);
  const own = ownLearnerIds(viewer);
  return rows.filter((row) => clubs.has(row.clubId) || own.has(row.learnerId));
}

export function scopedRegistrations(viewer: Viewer) {
  const rows = ofTenant(mockDb.eventRegistrations, viewer.tenantId);
  if (canManage(viewer)) return rows;
  const own = ownLearnerIds(viewer);
  const learnerPersons = new Set(
    ofTenant(mockDb.learners, viewer.tenantId)
      .filter((row) => own.has(row.id))
      .map((row) => row.personId),
  );
  const learnerProfiles = new Set(
    ofTenant(mockDb.roleProfiles, viewer.tenantId)
      .filter((row) => row.kind === "learner" && learnerPersons.has(row.personId))
      .map((row) => row.id),
  );
  const staff = staffProfileId(viewer);
  return rows.filter((row) => {
    if (row.attendeeRefId === null) return false;
    switch (row.attendeeKind) {
      case "learner":
        return learnerProfiles.has(row.attendeeRefId);
      case "guardian":
        return row.attendeeRefId === viewer.personId;
      case "staff":
        return row.attendeeRefId === staff;
      case "guest":
        return false;
    }
  });
}

function scopedHousePoints(viewer: Viewer) {
  const rows = ofTenant(mockDb.housePoints, viewer.tenantId);
  if (canManage(viewer) || viewer.permissions.has("m64.housepoints.award")) return rows;
  const own = ownLearnerIds(viewer);
  return rows.map((row) =>
    row.learnerId === null || own.has(row.learnerId) ? row : { ...row, learnerId: null },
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

export function registrationResponseSchema(viewer: Viewer) {
  return canManage(viewer)
    ? EventRegistrationSchema
    : EventRegistrationSchema.transform((row) => ({ ...row, providerReference: null }));
}

export const m64Handlers = [
  get("/campus-events", READ, (ctx) => {
    const kind = filterValue(ctx.url, "kind", CampusEventKindSchema);
    const status = filterValue(ctx.url, "status", CampusEventStatusSchema);
    const from = filterValue(ctx.url, "from", IsoDateSchema);
    const to = filterValue(ctx.url, "to", IsoDateSchema);
    const manage = canManage(ctx.viewer);
    const rows = ofTenant(mockDb.campusEvents, ctx.viewer.tenantId)
      .filter((row) => {
        const date = tenantDate(ctx.viewer.tenantId, row.startsAt);
        return (
          (manage || row.status !== "draft") &&
          (kind === null || row.kind === kind) &&
          (status === null || row.status === status) &&
          (from === null || date >= from) &&
          (to === null || date <= to)
        );
      })
      .sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt));
    return list(ctx, rows, pageSchema(CampusEventSchema));
  }),
  get("/clubs", READ, (ctx) => {
    const active = activeFilter(ctx.url);
    const manage = canManage(ctx.viewer);
    const rows = ofTenant(mockDb.clubs, ctx.viewer.tenantId)
      .filter((row) => (manage || row.active) && (active === null || row.active === active))
      .sort((a, b) => a.name.localeCompare(b.name));
    return list(ctx, rows, pageSchema(ClubSchema));
  }),
  get("/club-memberships", READ, (ctx) => {
    const clubId = filterValue(ctx.url, "clubId", IdSchema);
    const learnerId = filterValue(ctx.url, "learnerId", IdSchema);
    const rows = scopedMemberships(ctx.viewer)
      .filter(
        (row) =>
          (clubId === null || row.clubId === clubId) &&
          (learnerId === null || row.learnerId === learnerId),
      )
      .sort(
        (a, b) =>
          Number(a.leftOn !== null) - Number(b.leftOn !== null) ||
          b.joinedOn.localeCompare(a.joinedOn),
      );
    return list(ctx, rows, pageSchema(ClubMembershipSchema));
  }),
  get("/event-registrations", READ, (ctx) => {
    const eventId = filterValue(ctx.url, "eventId", IdSchema);
    const status = filterValue(ctx.url, "status", RegistrationStatusSchema);
    const rows = scopedRegistrations(ctx.viewer)
      .filter(
        (row) =>
          (eventId === null || row.eventId === eventId) &&
          (status === null || row.status === status),
      )
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
    return list(ctx, rows, pageSchema(registrationResponseSchema(ctx.viewer)));
  }),
  get("/houses", READ, (ctx) => {
    const active = activeFilter(ctx.url);
    const manage = canManage(ctx.viewer);
    const rows = ofTenant(mockDb.houses, ctx.viewer.tenantId)
      .filter((row) => (manage || row.active) && (active === null || row.active === active))
      .sort((a, b) => a.name.localeCompare(b.name));
    return list(ctx, rows, pageSchema(HouseSchema));
  }),
  get("/house-points", READ, (ctx) => {
    const houseId = filterValue(ctx.url, "houseId", IdSchema);
    const eventId = filterValue(ctx.url, "eventId", IdSchema);
    const rows = scopedHousePoints(ctx.viewer)
      .filter(
        (row) =>
          (houseId === null || row.houseId === houseId) &&
          (eventId === null || row.eventId === eventId),
      )
      .sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
    return list(ctx, rows, pageSchema(HousePointSchema));
  }),
  get("/event-plan-drafts", MANAGE, (ctx) => {
    const eventId = filterValue(ctx.url, "eventId", IdSchema);
    const decision = filterValue(ctx.url, "decision", EventPlanDecisionSchema);
    const rows = ofTenant(mockDb.eventPlanDrafts, ctx.viewer.tenantId)
      .filter(
        (row) =>
          (eventId === null || row.eventId === eventId) &&
          (decision === null || row.decision === decision),
      )
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
    return list(ctx, rows, pageSchema(EventPlanDraftSchema));
  }),
];
