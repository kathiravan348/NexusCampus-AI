import {
  SportTeamInputSchema,
  SportTeamPatchSchema,
  SportTeamSchema,
  SquadInputSchema,
  FixtureInputSchema,
  FixturePatchSchema,
  FixtureResultInputSchema,
  FixtureSchema,
  MatchContributionInputSchema,
  MatchContributionSchema,
} from "@nexus/contracts";
import { ApiFailure, tenantDate } from "../context";
import { mockDb } from "../db";
import {
  create,
  input,
  MANAGE,
  tenantRow,
  update,
  writeM65,
  type Context,
} from "./m65-training-writes";
import { newId } from "./write";

function checkCoaches(ctx: Context, ids: string[]) {
  const today = tenantDate(ctx.tenantId, new Date(ctx.now));
  for (const id of ids) {
    const staff = tenantRow(mockDb.roleProfiles, ctx.tenantId, id);
    if (staff.kind !== "staff") throw new ApiFailure("not_found");
    if (
      staff.status !== "active" ||
      staff.effectiveFrom > today ||
      (staff.effectiveTo !== null && staff.effectiveTo < today)
    )
      throw new ApiFailure("conflict");
  }
}

export const m65WriteHandlers = [
  writeM65("post", "/sport-teams", MANAGE, (ctx) => {
    const body = input(SportTeamInputSchema, ctx.raw);
    checkCoaches(ctx, body.coachStaffProfileIds);
    return create(
      mockDb.sportTeams,
      input(SportTeamSchema, {
        ...body,
        id: newId("sport-team"),
        tenantId: ctx.tenantId,
        squad: [],
      }),
      "sportTeam",
    );
  }),
  writeM65("patch", "/sport-teams/:id", MANAGE, (ctx) => {
    const old = tenantRow(mockDb.sportTeams, ctx.tenantId, ctx.id);
    const body = input(SportTeamPatchSchema, ctx.raw);
    if (body.coachStaffProfileIds) checkCoaches(ctx, body.coachStaffProfileIds);
    return update(
      mockDb.sportTeams,
      old,
      input(SportTeamSchema, {
        ...old,
        ...body,
      }),
      "sportTeam",
      Object.keys(body),
    );
  }),
  writeM65("post", "/sport-teams/:id/squad", MANAGE, (ctx) => {
    const old = tenantRow(mockDb.sportTeams, ctx.tenantId, ctx.id);
    const body = input(SquadInputSchema, ctx.raw);
    for (const member of body.squad) tenantRow(mockDb.learners, ctx.tenantId, member.learnerId);
    return update(
      mockDb.sportTeams,
      old,
      input(SportTeamSchema, {
        ...old,
        ...body,
      }),
      "sportTeam",
      ["squad"],
    );
  }),
  writeM65("post", "/sport-fixtures", MANAGE, (ctx) => {
    const body = input(FixtureInputSchema, ctx.raw);
    const team = tenantRow(mockDb.sportTeams, ctx.tenantId, body.teamId);
    if (body.houseId !== null) tenantRow(mockDb.houses, ctx.tenantId, body.houseId);
    if (body.eventId !== null) tenantRow(mockDb.campusEvents, ctx.tenantId, body.eventId);
    if (!team.active) throw new ApiFailure("conflict");
    return create(
      mockDb.sportFixtures,
      input(FixtureSchema, {
        ...body,
        id: newId("sport-fixture"),
        tenantId: ctx.tenantId,
        status: "scheduled",
        ourScore: null,
        theirScore: null,
        outcome: null,
        createdAt: ctx.now,
        updatedAt: ctx.now,
      }),
      "sportFixture",
    );
  }),
  writeM65("patch", "/sport-fixtures/:id", MANAGE, (ctx) => {
    const old = tenantRow(mockDb.sportFixtures, ctx.tenantId, ctx.id);
    const body = input(FixturePatchSchema, ctx.raw);
    if (old.status !== "scheduled" && old.status !== "postponed") throw new ApiFailure("conflict");
    return update(
      mockDb.sportFixtures,
      old,
      input(FixtureSchema, {
        ...old,
        ...body,
        updatedAt: ctx.now,
      }),
      "sportFixture",
      [...Object.keys(body), "updatedAt"],
    );
  }),
  writeM65("post", "/sport-fixtures/:id/result", MANAGE, (ctx) => {
    const old = tenantRow(mockDb.sportFixtures, ctx.tenantId, ctx.id);
    const body = input(FixtureResultInputSchema, ctx.raw);
    if (old.status !== "scheduled") throw new ApiFailure("conflict");
    const outcome =
      body.ourScore > body.theirScore ? "win" : body.ourScore < body.theirScore ? "loss" : "draw";
    return update(
      mockDb.sportFixtures,
      old,
      input(FixtureSchema, {
        ...old,
        ...body,
        status: "played",
        outcome,
        updatedAt: ctx.now,
      }),
      "sportFixture",
      ["ourScore", "theirScore", "status", "outcome", "updatedAt"],
    );
  }),
  writeM65("post", "/sport-fixtures/:id/contributions", MANAGE, (ctx) => {
    const fixture = tenantRow(mockDb.sportFixtures, ctx.tenantId, ctx.id);
    const body = input(MatchContributionInputSchema, ctx.raw);
    const team = tenantRow(mockDb.sportTeams, ctx.tenantId, fixture.teamId);
    tenantRow(mockDb.learners, ctx.tenantId, body.learnerId);
    if (
      fixture.status !== "played" ||
      !team.squad.some((member) => member.learnerId === body.learnerId)
    )
      throw new ApiFailure("conflict");
    return create(
      mockDb.matchContributions,
      input(MatchContributionSchema, {
        ...body,
        id: newId("match-contribution"),
        tenantId: ctx.tenantId,
        fixtureId: fixture.id,
      }),
      "matchContribution",
    );
  }),
];
