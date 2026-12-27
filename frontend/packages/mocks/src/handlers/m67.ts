import {
  GuidanceSessionSchema,
  IdSchema,
  JobMatchDecisionSchema,
  JobMatchSchema,
  PlacementApplicationSchema,
  PlacementApplicationStatusSchema,
  PlacementDriveSchema,
  PlacementDriveStatusSchema,
  PlacementOfferSchema,
  PlacementOfferStatusSchema,
  RecruiterSchema,
  RecruiterStatusSchema,
  ResumeReviewSchema,
  pageSchema,
} from "@nexus/contracts";
import { ApiFailure, ofTenant, tenantDate, type Viewer } from "../context";
import { mockDb } from "../db";
import { ownLearnerIds } from "./m37";
import { found, get, list, sorted, newest, namedIn } from "./route";

const READ = { module: "M67", permission: "m67.placement.read" } as const;
const canManage = (viewer: Viewer) => viewer.permissions.has("m67.placement.manage");

export function ownLearners(viewer: Viewer): Set<string> {
  const own = ownLearnerIds(viewer);
  return new Set(
    ofTenant(mockDb.learners, viewer.tenantId)
      .filter((row) => own.has(row.id) && row.personId === viewer.personId)
      .map((row) => row.id),
  );
}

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

function filterValue<T>(
  url: URL,
  key: string,
  schema: { safeParse(value: unknown): { success: true; data: T } | { success: false } },
): T | null {
  const value = url.searchParams.get(key)?.trim() ?? null;
  if (value === null) return null;
  const parsed = schema.safeParse(value);
  if (!parsed.success) {
    throw new ApiFailure("invalid_request", [{ path: key, message: "Invalid filter value" }]);
  }
  return parsed.data;
}

function filterId(
  url: URL,
  key: string,
  rows: readonly { id: string; tenantId: string }[],
  viewer: Viewer,
): string | null {
  const id = filterValue(url, key, IdSchema);
  if (id !== null) found(ofTenant(rows, viewer.tenantId).find((row) => row.id === id));
  return id;
}

export const m67Handlers = [
  get("/recruiters", READ, (ctx) => {
    const { viewer } = ctx;
    const status = filterValue(ctx.url, "status", RecruiterStatusSchema);
    const manage = canManage(viewer);
    const rows = ofTenant(mockDb.recruiters, viewer.tenantId)
      .filter(
        (row) => (status === null || row.status === status) && (manage || row.status === "active"),
      )
      .sort((a, b) => a.name.localeCompare(b.name));
    return list(ctx, rows, pageSchema(RecruiterSchema));
  }),
  get("/placement-drives", READ, (ctx) => {
    const { viewer } = ctx;
    const status = filterValue(ctx.url, "status", PlacementDriveStatusSchema);
    const recruiterId = filterId(ctx.url, "recruiterId", mockDb.recruiters, viewer);
    const manage = canManage(viewer);
    const rows = ofTenant(mockDb.placementDrives, viewer.tenantId)
      .filter(
        (row) =>
          (status === null || row.status === status) &&
          (recruiterId === null || row.recruiterId === recruiterId) &&
          (manage || row.status !== "draft"),
      )
      .sort((a, b) => Date.parse(b.opensAt) - Date.parse(a.opensAt));
    return list(ctx, rows, pageSchema(PlacementDriveSchema));
  }),
  get("/placement-applications", READ, (ctx) => {
    const { viewer } = ctx;
    const status = filterValue(ctx.url, "status", PlacementApplicationStatusSchema);
    const driveId = filterId(ctx.url, "driveId", mockDb.placementDrives, viewer);
    const own = ownLearners(viewer);
    const manage = canManage(viewer);
    const rows = ofTenant(mockDb.placementApplications, viewer.tenantId)
      .filter(
        (row) =>
          (status === null || row.status === status) &&
          (driveId === null || row.driveId === driveId) &&
          (manage || own.has(row.learnerId)),
      )
      .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
    return list(
      ctx,
      sorted(
        rows.filter(namedIn(ctx.url)),
        newest((row) => row.updatedAt),
      ),
      pageSchema(PlacementApplicationSchema),
    );
  }),
  get("/placement-offers", READ, (ctx) => {
    const { viewer } = ctx;
    const status = filterValue(ctx.url, "status", PlacementOfferStatusSchema);
    const applicationId = filterId(ctx.url, "applicationId", mockDb.placementApplications, viewer);
    const own = ownLearners(viewer);
    const manage = canManage(viewer);
    const applications = new Set(
      ofTenant(mockDb.placementApplications, viewer.tenantId)
        .filter((row) => own.has(row.learnerId))
        .map((row) => row.id),
    );
    const rows = ofTenant(mockDb.placementOffers, viewer.tenantId)
      .filter(
        (row) =>
          (status === null || row.status === status) &&
          (applicationId === null || row.applicationId === applicationId) &&
          (manage || applications.has(row.applicationId)),
      )
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
    return list(ctx, rows, pageSchema(PlacementOfferSchema));
  }),
  get("/guidance-sessions", READ, (ctx) => {
    const { viewer } = ctx;
    const learnerId = filterId(ctx.url, "learnerId", mockDb.learners, viewer);
    const own = ownLearners(viewer);
    const staff = staffProfileId(viewer);
    const manage = canManage(viewer);
    const rows = ofTenant(mockDb.guidanceSessions, viewer.tenantId)
      .filter(
        (row) =>
          (learnerId === null || row.learnerId === learnerId) &&
          (manage || own.has(row.learnerId) || row.counsellorStaffProfileId === staff),
      )
      .sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
    return list(ctx, rows, pageSchema(GuidanceSessionSchema));
  }),
  get("/resume-reviews", READ, (ctx) => {
    const { viewer } = ctx;
    const applicationId = filterId(ctx.url, "applicationId", mockDb.placementApplications, viewer);
    const own = ownLearners(viewer);
    const rows = ofTenant(mockDb.resumeReviews, viewer.tenantId)
      .filter(
        (row) =>
          (applicationId === null || row.applicationId === applicationId) && own.has(row.learnerId),
      )
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
    return list(ctx, rows, pageSchema(ResumeReviewSchema));
  }),
  get("/job-matches", READ, (ctx) => {
    const { viewer } = ctx;
    const decision = filterValue(ctx.url, "decision", JobMatchDecisionSchema);
    const driveId = filterId(ctx.url, "driveId", mockDb.placementDrives, viewer);
    const own = ownLearners(viewer);
    const decide = viewer.permissions.has("m67.match.decide");
    const rows = ofTenant(mockDb.jobMatches, viewer.tenantId)
      .filter(
        (row) =>
          (decision === null || row.decision === decision) &&
          (driveId === null || row.driveId === driveId) &&
          (decide || (own.has(row.learnerId) && row.decision === "shown")),
      )
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
    return list(ctx, rows, pageSchema(JobMatchSchema));
  }),
];
