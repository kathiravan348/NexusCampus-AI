import {
  EnrolmentSchema,
  LearnerDocumentSchema,
  LearnerSchema,
  LearnerSearchSchema,
  pageSchema,
  type Learner,
} from "@nexus/contracts";
import { ApiFailure, familyOf, ofTenant, type Viewer } from "../context";
import { mockDb } from "../db";
import { learnerFilter, narrowLearners } from "./lists";
import { m13WriteHandlers } from "./m13Writes";
import { learnersAt } from "./places";
import { found, get, list, ok, searched, type RouteContext } from "./route";
import { readBody, writeRoute } from "./write";

const M = { module: "M13" } as const;
const READ = "m13.learner.read";
const READ_RESTRICTED = "m13.learner.read_restricted";

export function learnerAccess(viewer: Viewer) {
  const learners = ofTenant(mockDb.learners, viewer.tenantId);
  const family = familyOf(viewer);
  if (viewer.permissions.has(READ)) {
    const here = learnersAt(viewer, READ);
    return {
      learners: learners.filter((row) => here.has(row.id) || family.has(row.personId)),
      family,
    };
  }

  const visible = learners.filter((learner) => family.has(learner.personId));
  if (visible.length === 0) throw new ApiFailure("forbidden");
  return { learners: visible, family };
}

export function maskLearner(
  learner: Learner,
  viewer: Viewer,
  family: ReadonlySet<string>,
): Learner {
  // Health flags follow the place of their own right, which can be another place than the list's.
  if (family.has(learner.personId) || learnersAt(viewer, READ_RESTRICTED).has(learner.id)) {
    return learner;
  }

  const sensitive = new Set(
    ofTenant(mockDb.customFieldDefinitions, viewer.tenantId)
      .filter((field) => field.entity === "learner" && field.sensitive)
      .map((field) => field.key),
  );
  return {
    ...learner,
    healthFlags: [],
    customFields: Object.fromEntries(
      Object.entries(learner.customFields).filter(([key]) => !sensitive.has(key)),
    ),
  };
}

function findLearner(ctx: RouteContext, learners: readonly Learner[]): Learner {
  return found(learners.find((learner) => learner.id === ctx.params["id"]));
}

export const m13Handlers = [
  ...m13WriteHandlers,
  get("/learners", M, (ctx) => {
    const { learners, family } = learnerAccess(ctx.viewer);
    return list(
      ctx,
      narrowLearners(ctx.viewer, learners, learnerFilter(ctx.url)),
      pageSchema(LearnerSchema),
      (learner) => maskLearner(learner, ctx.viewer, family),
    );
  }),
  writeRoute("post", "/learners/search", { ...M, permission: null }, async (ctx) => {
    const { learners, family } = learnerAccess(ctx.viewer);
    const wanted = await readBody(ctx.request, LearnerSearchSchema);
    return searched(
      ctx,
      narrowLearners(ctx.viewer, learners, wanted),
      wanted,
      (learner) => maskLearner(learner, ctx.viewer, family),
      pageSchema(LearnerSchema),
    );
  }),
  get("/learners/:id", M, (ctx) => {
    const { learners, family } = learnerAccess(ctx.viewer);
    return ok(LearnerSchema, maskLearner(findLearner(ctx, learners), ctx.viewer, family));
  }),
  get("/learners/:id/enrolments", M, (ctx) => {
    const learner = findLearner(ctx, learnerAccess(ctx.viewer).learners);
    const enrolments = ofTenant(mockDb.enrolments, ctx.viewer.tenantId);
    return list(
      ctx,
      enrolments.filter((row) => row.learnerId === learner.id),
      pageSchema(EnrolmentSchema),
    );
  }),
  get("/learners/:id/documents", M, (ctx) => {
    const learner = findLearner(ctx, learnerAccess(ctx.viewer).learners);
    const documents = ofTenant(mockDb.learnerDocuments, ctx.viewer.tenantId);
    return list(
      ctx,
      documents.filter((row) => row.learnerId === learner.id),
      pageSchema(LearnerDocumentSchema),
    );
  }),
];
