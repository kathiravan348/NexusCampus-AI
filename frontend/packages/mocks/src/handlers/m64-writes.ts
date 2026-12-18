import {
  CampusEventInputSchema,
  CampusEventPatchSchema,
  CampusEventSchema,
  ClubInputSchema,
  ClubPatchSchema,
  ClubSchema,
  ClubMembershipInputSchema,
  ClubMembershipSchema,
  HousePointInputSchema,
  HousePointSchema,
  EventPlanDecisionInputSchema,
  EventPlanDraftSchema,
} from "@nexus/contracts";
import { ApiFailure, tenantDate } from "../context";
import { mockDb } from "../db";
import { ledClubIds } from "./m64";
import { newId } from "./write";
import {
  input,
  MANAGE,
  REGISTER,
  reservedTickets,
  save,
  tenantRow,
  writeM64,
  type Context,
} from "./m64-ticket-writes";

function event(ctx: Context, patch: boolean) {
  const { tenantId } = ctx.viewer;
  const previous = patch ? tenantRow(mockDb.campusEvents, tenantId, ctx.id) : undefined;
  const data = patch
    ? input(CampusEventPatchSchema, ctx.raw)
    : input(CampusEventInputSchema, ctx.raw);
  const row = input(CampusEventSchema, {
    status: "draft",
    ...previous,
    ...data,
    id: previous?.id ?? newId("campus-event"),
    tenantId,
    createdByStaffProfileId: previous?.createdByStaffProfileId ?? ctx.staffId,
    createdAt: previous?.createdAt ?? ctx.now,
    updatedAt: ctx.now,
  });
  if (row.campusId !== null) tenantRow(mockDb.campuses, tenantId, row.campusId);
  if (previous) {
    if (
      row.status !== previous.status &&
      !(
        (previous.status === "draft" && ["published", "cancelled"].includes(row.status)) ||
        (previous.status === "published" && ["completed", "cancelled"].includes(row.status))
      )
    )
      throw new ApiFailure("conflict");
    if (row.capacity !== null && row.capacity < reservedTickets(tenantId, row.id))
      throw new ApiFailure("conflict");
    if (
      (row.ticketPrice !== previous.ticketPrice || row.currency !== previous.currency) &&
      mockDb.eventRegistrations.some(
        (r) => r.tenantId === tenantId && r.eventId === row.id && r.payment !== "free",
      )
    )
      throw new ApiFailure("conflict");
  }
  return save(mockDb.campusEvents, row, "campusEvent", previous, Object.keys(data));
}

function club(ctx: Context, patch: boolean) {
  const { tenantId } = ctx.viewer;
  const previous = patch ? tenantRow(mockDb.clubs, tenantId, ctx.id) : undefined;
  const data = patch ? input(ClubPatchSchema, ctx.raw) : input(ClubInputSchema, ctx.raw);
  const row = input(ClubSchema, {
    ...previous,
    ...data,
    id: previous?.id ?? newId("club"),
    tenantId,
  });
  const today = tenantDate(tenantId);
  for (const id of row.leaderStaffProfileIds) {
    const profile = tenantRow(mockDb.roleProfiles, tenantId, id);
    if (
      profile.kind !== "staff" ||
      profile.status !== "active" ||
      profile.effectiveFrom > today ||
      (profile.effectiveTo !== null && profile.effectiveTo < today)
    )
      throw new ApiFailure("conflict");
  }
  return save(mockDb.clubs, row, "club", previous, Object.keys(data));
}

function scopedClub(ctx: Context, id: string) {
  if (!ctx.viewer.permissions.has(MANAGE) && !ledClubIds(ctx.viewer).has(id))
    throw new ApiFailure("not_found");
  return tenantRow(mockDb.clubs, ctx.viewer.tenantId, id);
}

function member(ctx: Context) {
  const { tenantId } = ctx.viewer;
  const data = input(ClubMembershipInputSchema, ctx.raw);
  const club = scopedClub(ctx, data.clubId);
  tenantRow(mockDb.learners, tenantId, data.learnerId);
  const open = mockDb.clubMemberships.filter(
    (m) => m.tenantId === tenantId && m.clubId === club.id && m.leftOn === null,
  );
  if (
    !club.active ||
    open.some((m) => m.learnerId === data.learnerId) ||
    (club.maxMembers !== null && open.length >= club.maxMembers)
  )
    throw new ApiFailure("conflict");
  const row = input(ClubMembershipSchema, {
    ...data,
    id: newId("club-member"),
    tenantId,
    joinedOn: tenantDate(tenantId, ctx.now),
    leftOn: null,
  });
  return save(mockDb.clubMemberships, row, "clubMembership");
}

function leave(ctx: Context) {
  const previous = tenantRow(mockDb.clubMemberships, ctx.viewer.tenantId, ctx.id);
  scopedClub(ctx, previous.clubId);
  if (previous.leftOn !== null) throw new ApiFailure("conflict");
  const row = input(ClubMembershipSchema, {
    ...previous,
    leftOn: tenantDate(previous.tenantId, ctx.now),
  });
  return save(mockDb.clubMemberships, row, "clubMembership", previous, ["leftOn"]);
}

function award(ctx: Context) {
  const { tenantId } = ctx.viewer;
  const data = input(HousePointInputSchema, ctx.raw);
  if (!tenantRow(mockDb.houses, tenantId, data.houseId).active) throw new ApiFailure("conflict");
  if (data.learnerId !== null) tenantRow(mockDb.learners, tenantId, data.learnerId);
  if (data.eventId !== null) tenantRow(mockDb.campusEvents, tenantId, data.eventId);
  const row = input(HousePointSchema, {
    ...data,
    id: newId("house-point"),
    tenantId,
    awardedByStaffProfileId: ctx.staffId,
    at: ctx.now,
  });
  return save(mockDb.housePoints, row, "housePoint");
}

function decide(ctx: Context) {
  const previous = tenantRow(mockDb.eventPlanDrafts, ctx.viewer.tenantId, ctx.id);
  if (previous.decision !== "pending") throw new ApiFailure("conflict");
  const data = input(EventPlanDecisionInputSchema, ctx.raw);
  const row = input(EventPlanDraftSchema, {
    ...previous,
    ...data,
    sections: data.sections ?? previous.sections,
    decidedByStaffProfileId: ctx.staffId,
    decidedAt: ctx.now,
  });
  return save(mockDb.eventPlanDrafts, row, "eventPlanDraft", previous, [
    ...Object.keys(data),
    "decidedByStaffProfileId",
    "decidedAt",
  ]);
}

export const m64WriteHandlers = [
  writeM64("post", "/campus-events", [MANAGE], (ctx) => event(ctx, false)),
  writeM64("patch", "/campus-events/:id", [MANAGE], (ctx) => event(ctx, true)),
  writeM64("post", "/clubs", [MANAGE], (ctx) => club(ctx, false)),
  writeM64("patch", "/clubs/:id", [MANAGE], (ctx) => club(ctx, true)),
  writeM64("post", "/club-memberships", [MANAGE, REGISTER], member),
  writeM64("post", "/club-memberships/:id/leave", [MANAGE, REGISTER], leave),
  writeM64("post", "/house-points", [MANAGE, "m64.housepoints.award"], award),
  writeM64("post", "/event-plan-drafts/:id/decide", [MANAGE], decide),
];
