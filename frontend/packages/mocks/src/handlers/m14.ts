import {
  AuthorisedPickupSchema,
  GuardianRelationshipViewSchema,
  HouseholdSchema,
  pageSchema,
} from "@nexus/contracts";
import { ApiFailure, familyOf, ofTenant, type Viewer } from "../context";
import { mockDb } from "../db";
import { learnersAt } from "./places";
import { found, get, list, param, type RouteContext } from "./route";

import { m14WriteHandlers } from "./m14Writes";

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

export const m14Handlers = [
  ...m14WriteHandlers,
  get("/households", M, (ctx) => {
    const people = familyScope(ctx.viewer);
    const households = ofTenant(mockDb.households, ctx.viewer.tenantId);
    return list(
      ctx,
      // A brother or sister out of reach is not named.
      households
        .map((row) => ({
          ...row,
          learnerPersonIds: row.learnerPersonIds.filter((id) => people.has(id)),
        }))
        .filter((row) => row.learnerPersonIds.length > 0),
      pageSchema(HouseholdSchema),
    );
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
