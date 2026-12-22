import {
  PlacementOfferResponseInputSchema,
  PlacementApplicationInputSchema,
  PlacementApplicationSchema,
  PlacementOfferSchema,
  ResumeReviewRequestInputSchema,
  ResumeReviewSchema,
} from "@nexus/contracts";
import { ApiFailure, tenantDate } from "../context";
import { mockDb } from "../db";
import { checkResumeFile, invalid, m67FileHandlers } from "./m67-files";
import { newId } from "./write";
import { input, scopedSave, SUBMIT, tenantRow, writeM67, type Context } from "./m67-writes";

function ownApplication(ctx: Context, id: string) {
  const row = tenantRow(mockDb.placementApplications, ctx.viewer.tenantId, id);
  if (row.learnerId !== ctx.actor) throw new ApiFailure("not_found");
  return row;
}

function own(ctx: Context, row: { learnerId: string }) {
  return row.learnerId === ctx.actor;
}

/** The learner's own active enrolment today decides; an empty list means every programme (D251). */
function inProgrammes(ctx: Context, programmeIds: readonly string[]) {
  const { tenantId } = ctx.viewer;
  const today = tenantDate(tenantId, ctx.now);
  return (
    programmeIds.length === 0 ||
    mockDb.enrolments.some(
      (row) =>
        row.tenantId === tenantId &&
        row.learnerId === ctx.actor &&
        row.status === "active" &&
        programmeIds.includes(row.programId) &&
        row.effectiveFrom <= today &&
        (row.effectiveTo === null || row.effectiveTo >= today),
    )
  );
}

function apply(ctx: Context) {
  const { tenantId } = ctx.viewer;
  const data = input(PlacementApplicationInputSchema, ctx.raw);
  checkResumeFile(tenantId, ctx.actor, data.resumeFileId);
  const drive = tenantRow(mockDb.placementDrives, tenantId, data.driveId);
  const now = Date.parse(ctx.now);
  if (
    drive.status !== "open" ||
    now < Date.parse(drive.opensAt) ||
    now > Date.parse(drive.closesAt) ||
    mockDb.placementApplications.some(
      (a) =>
        a.tenantId === tenantId &&
        a.learnerId === ctx.actor &&
        a.driveId === drive.id &&
        a.status !== "withdrawn",
    )
  )
    throw new ApiFailure("conflict");
  if (!inProgrammes(ctx, drive.eligibility.programmeIds)) {
    throw invalid("driveId");
  }
  const row = input(PlacementApplicationSchema, {
    ...data,
    tenantId,
    id: newId("placement-application"),
    learnerId: ctx.actor,
    status: "applied",
    currentRound: 0,
    decidedByStaffProfileId: null,
    createdAt: ctx.now,
    updatedAt: ctx.now,
  });
  return scopedSave(
    mockDb.placementApplications,
    row,
    "placementApplication",
    undefined,
    Object.keys(row),
    own,
  );
}

function withdraw(ctx: Context) {
  const previous = ownApplication(ctx, ctx.id);
  if (!["applied", "shortlisted", "in_rounds"].includes(previous.status))
    throw new ApiFailure("conflict");
  const row = input(PlacementApplicationSchema, {
    ...previous,
    status: "withdrawn",
    updatedAt: ctx.now,
  });
  return scopedSave(
    mockDb.placementApplications,
    row,
    "placementApplication",
    previous,
    ["status", "updatedAt"],
    own,
  );
}

function respond(ctx: Context) {
  const previous = tenantRow(mockDb.placementOffers, ctx.viewer.tenantId, ctx.id);
  ownApplication(ctx, previous.applicationId);
  if (previous.status !== "offered") throw new ApiFailure("conflict");
  const data = input(PlacementOfferResponseInputSchema, ctx.raw);
  const row = input(PlacementOfferSchema, {
    ...previous,
    status: data.response,
    respondedAt: ctx.now,
  });
  return scopedSave(
    mockDb.placementOffers,
    row,
    "placementOffer",
    previous,
    ["status", "respondedAt"],
    (context, current) => {
      ownApplication(context, current.applicationId);
      return true;
    },
  );
}

function review(ctx: Context) {
  const { tenantId } = ctx.viewer;
  const data = input(ResumeReviewRequestInputSchema, ctx.raw);
  if (data.applicationId !== null) ownApplication(ctx, data.applicationId);
  const today = tenantDate(tenantId, ctx.now);
  const count = mockDb.resumeReviews.filter(
    (r) =>
      r.tenantId === tenantId &&
      r.learnerId === ctx.actor &&
      tenantDate(tenantId, r.createdAt) === today,
  ).length;
  if (count >= 3) throw new ApiFailure("conflict");
  const row = input(ResumeReviewSchema, {
    ...data,
    tenantId,
    learnerId: ctx.actor,
    id: newId("resume-review"),
    aiGenerated: true,
    suggestions: [
      { section: "Experience", suggestion: "Describe achievements using specific examples." },
    ],
    reasons: ["Specific examples help readers understand experience."],
    createdAt: ctx.now,
  });
  return scopedSave(
    mockDb.resumeReviews,
    row,
    "resumeReview",
    undefined,
    Object.keys(row),
    (context, current) => {
      if (current.applicationId !== null) ownApplication(context, current.applicationId);
      return own(context, current);
    },
  );
}

export const m67LearnerWriteHandlers = [
  writeM67("post", "/placement-applications", SUBMIT, apply),
  writeM67("post", "/placement-applications/:id/withdraw", SUBMIT, withdraw),
  writeM67("post", "/placement-offers/:id/respond", SUBMIT, respond),
  writeM67("post", "/resume-reviews", SUBMIT, review),
  ...m67FileHandlers,
];
