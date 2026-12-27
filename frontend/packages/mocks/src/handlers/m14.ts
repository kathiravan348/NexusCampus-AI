import {
  AuthorisedPickupSchema,
  GuardianRelationshipViewSchema,
  HouseholdSchema,
  HouseholdSearchSchema,
  pageSchema,
} from "@nexus/contracts";
import { ApiFailure, familyOf, ofTenant, type Viewer } from "../context";
import { mockDb } from "../db";
import { findHouseholds } from "./lists";
import { learnersAt } from "./places";
import { found, get, list, param, searched, type RouteContext } from "./route";

import { m14WriteHandlers } from "./m14Writes";
import { readBody, writeRoute } from "./write";

const M = { module: "M14" } as const;
const READ = "m14.family.read";
const READ_RESTRICTED = "m14.family.read_restricted";

function familyScope(viewer: Viewer) {
  const learners = ofTenant(mockDb.learners, viewer.tenantId);
  const canReadAll = viewer.permissions.has(READ);
  const family = familyOf(viewer);
  const here = learnersAt(viewer, READ);
  const people = new Set(
    learners
      .filter((row) => here.has(row.id) || family.has(row.personId))
      .map((row) => row.personId),
  );
  if (!canReadAll && people.size === 0) throw new ApiFailure("forbidden");
  return people;
}

function matchesLearner(ctx: RouteContext) {
  const people = familyScope(ctx.viewer);
  const learnerPersonId = param(ctx.url, "learnerPersonId");
  if (learnerPersonId !== null) {
    found(people.has(learnerPersonId) ? learnerPersonId : undefined);
  }
  return (row: { learnerPersonId: string }) =>
    people.has(row.learnerPersonId) &&
    (learnerPersonId === null || row.learnerPersonId === learnerPersonId);
}

/** A brother or sister out of reach is not named. */
function readableHouseholds(viewer: Viewer) {
  const people = familyScope(viewer);
  return ofTenant(mockDb.households, viewer.tenantId)
    .map((row) => ({
      ...row,
      learnerPersonIds: row.learnerPersonIds.filter((id) => people.has(id)),
    }))
    .filter((row) => row.learnerPersonIds.length > 0);
}

export const m14Handlers = [
  ...m14WriteHandlers,
  get("/households", M, (ctx) =>
    list(ctx, readableHouseholds(ctx.viewer), pageSchema(HouseholdSchema)),
  ),
  writeRoute("post", "/households/search", { ...M, permission: null }, async (ctx) => {
    const households = readableHouseholds(ctx.viewer);
    const wanted = await readBody(ctx.request, HouseholdSearchSchema);
    const rows = findHouseholds(ctx.viewer, households, wanted.search);
    return searched(ctx, rows, wanted, (row) => row, pageSchema(HouseholdSchema));
  }),
  get("/guardian-relationships", M, (ctx) => {
    const matches = matchesLearner(ctx);
    const restricted = learnersAt(ctx.viewer, READ_RESTRICTED);
    const open = new Set(
      ofTenant(mockDb.learners, ctx.viewer.tenantId)
        .filter((row) => restricted.has(row.id))
        .map((row) => row.personId),
    );
    const relationships = ofTenant(mockDb.guardianRelationships, ctx.viewer.tenantId)
      .filter(matches)
      .map((row) => (open.has(row.learnerPersonId) ? row : { ...row, courtOrderNote: null }));
    return list(ctx, relationships, pageSchema(GuardianRelationshipViewSchema));
  }),
  get("/authorised-pickups", M, (ctx) => {
    const matches = matchesLearner(ctx);
    const pickups = ofTenant(mockDb.authorisedPickups, ctx.viewer.tenantId).filter(matches);
    return list(ctx, pickups, pageSchema(AuthorisedPickupSchema));
  }),
];
