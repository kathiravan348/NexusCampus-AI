import {
  AppraisalAiSuggestionSchema,
  AppraisalCycleSchema,
  AppraisalReviewSchema,
  PdCourseSchema,
  StaffCertificationSchema,
  StaffGoalSchema,
  StaffObservationSchema,
  pageSchema,
  type StaffObservation,
} from "@nexus/contracts";
import { ApiFailure, ofTenant, type Viewer } from "../context";
import { mockDb } from "../db";
import { found, get, list, newest, ok, param, type RouteContext } from "./route";

const APPRAISAL = { module: "M50", permission: "m50.appraisal.read" } as const;
const PD = { module: "M50", permission: "m50.pd.read" } as const;
const MANAGE = { module: "M50", permission: "m50.appraisal.manage" } as const;

function canManage(viewer: Viewer): boolean {
  return viewer.permissions.has("m50.appraisal.manage");
}

function ownStaffProfileId(viewer: Viewer): string | null {
  return (
    ofTenant(mockDb.roleProfiles, viewer.tenantId).find(
      (profile) => profile.kind === "staff" && profile.personId === viewer.personId,
    )?.id ?? null
  );
}

function ownStaffEmploymentId(viewer: Viewer): string | null {
  const profileId = ownStaffProfileId(viewer);
  if (profileId === null) return null;
  return (
    ofTenant(mockDb.staffEmployments, viewer.tenantId).find(
      (employment) => employment.staffProfileId === profileId,
    )?.id ?? null
  );
}

function tenantFilter(
  rows: readonly { readonly id: string; readonly tenantId: string }[],
  tenantId: string,
  url: URL,
  key: string,
): string | null {
  const id = param(url, key);
  if (id !== null && !ofTenant(rows, tenantId).some((row) => row.id === id)) {
    throw new ApiFailure("not_found");
  }
  return id;
}

function filterByEmploymentScope<
  T extends { readonly tenantId: string; readonly staffEmploymentId: string },
>(rows: readonly T[], ctx: RouteContext): T[] {
  const tenantId = ctx.viewer.tenantId;
  const tenantRows = ofTenant(rows, tenantId);
  if (canManage(ctx.viewer)) {
    const requested = tenantFilter(mockDb.staffEmployments, tenantId, ctx.url, "staffEmploymentId");
    return requested === null
      ? tenantRows
      : tenantRows.filter((row) => row.staffEmploymentId === requested);
  }
  const requested = param(ctx.url, "staffEmploymentId");
  const ownEmpId = ownStaffEmploymentId(ctx.viewer);
  if (requested !== null && (ownEmpId === null || requested !== ownEmpId)) {
    throw new ApiFailure("not_found");
  }
  if (ownEmpId === null) return [];
  return tenantRows.filter((row) => row.staffEmploymentId === ownEmpId);
}

function canSeeObservation(row: StaffObservation, viewer: Viewer): boolean {
  if (canManage(viewer)) return true;
  const ownId = ownStaffProfileId(viewer);
  if (ownId === null) return false;
  if (row.observerStaffProfileId === ownId) return true;
  return row.observedStaffProfileId === ownId && row.status !== "draft";
}

export const m50Handlers = [
  get("/appraisal-cycles", APPRAISAL, (ctx) =>
    list(
      ctx,
      [...ofTenant(mockDb.appraisalCycles, ctx.viewer.tenantId)].sort(
        newest((row) => row.startsOn),
      ),
      pageSchema(AppraisalCycleSchema),
    ),
  ),
  get("/staff-goals", APPRAISAL, (ctx) =>
    list(
      ctx,
      // Goals without a date stand on top.
      [...filterByEmploymentScope(mockDb.staffGoals, ctx)].sort(newest((row) => row.dueOn ?? "9")),
      pageSchema(StaffGoalSchema),
    ),
  ),
  get("/staff-observations", APPRAISAL, (ctx) => {
    const staff = param(ctx.url, "staffProfileId");
    const rows = ofTenant(mockDb.staffObservations, ctx.viewer.tenantId)
      .filter((row) => canSeeObservation(row, ctx.viewer))
      .filter((row) => staff === null || row.observedStaffProfileId === staff)
      .sort(newest((row) => row.observedAt));
    return list(ctx, rows, pageSchema(StaffObservationSchema));
  }),
  get("/staff-observations/:id", APPRAISAL, (ctx) => {
    const row = found(
      ofTenant(mockDb.staffObservations, ctx.viewer.tenantId).find(
        (item) => item.id === ctx.params["id"],
      ),
    );
    if (!canSeeObservation(row, ctx.viewer)) throw new ApiFailure("not_found");
    return ok(StaffObservationSchema, row);
  }),
  get("/appraisal-reviews", APPRAISAL, (ctx) => {
    const appraisalCycleId = tenantFilter(
      mockDb.appraisalCycles,
      ctx.viewer.tenantId,
      ctx.url,
      "appraisalCycleId",
    );
    const scoped = [...filterByEmploymentScope(mockDb.appraisalReviews, ctx)].sort(
      newest((row) => row.createdAt),
    );
    const rows =
      appraisalCycleId === null
        ? scoped
        : scoped.filter((row) => row.appraisalCycleId === appraisalCycleId);
    return list(ctx, rows, pageSchema(AppraisalReviewSchema));
  }),
  get("/appraisal-reviews/:id", APPRAISAL, (ctx) => {
    const row = found(
      ofTenant(mockDb.appraisalReviews, ctx.viewer.tenantId).find(
        (item) => item.id === ctx.params["id"],
      ),
    );
    if (!canManage(ctx.viewer)) {
      const ownEmpId = ownStaffEmploymentId(ctx.viewer);
      if (ownEmpId === null || row.staffEmploymentId !== ownEmpId) {
        throw new ApiFailure("not_found");
      }
    }
    return ok(AppraisalReviewSchema, row);
  }),
  get("/pd-courses", PD, (ctx) =>
    list(
      ctx,
      [...ofTenant(mockDb.pdCourses, ctx.viewer.tenantId)].sort(
        newest((row) => row.startsOn ?? ""),
      ),
      pageSchema(PdCourseSchema),
    ),
  ),
  get("/staff-certifications", APPRAISAL, (ctx) => {
    const tenantId = ctx.viewer.tenantId;
    const tenantRows = [...ofTenant(mockDb.staffCertifications, tenantId)].sort(
      newest((row) => row.issuedOn),
    );
    const requested = param(ctx.url, "staffProfileId");
    if (canManage(ctx.viewer)) {
      if (requested === null) return list(ctx, tenantRows, pageSchema(StaffCertificationSchema));
      const exists = ofTenant(mockDb.roleProfiles, tenantId).some(
        (profile) => profile.kind === "staff" && profile.id === requested,
      );
      if (!exists) throw new ApiFailure("not_found");
      return list(
        ctx,
        tenantRows.filter((row) => row.staffProfileId === requested),
        pageSchema(StaffCertificationSchema),
      );
    }
    const ownId = ownStaffProfileId(ctx.viewer);
    if (requested !== null && (ownId === null || requested !== ownId)) {
      throw new ApiFailure("not_found");
    }
    if (ownId === null) return list(ctx, [], pageSchema(StaffCertificationSchema));
    return list(
      ctx,
      tenantRows.filter((row) => row.staffProfileId === ownId),
      pageSchema(StaffCertificationSchema),
    );
  }),
  get("/appraisal-ai-suggestions", MANAGE, (ctx) => {
    const tenantId = ctx.viewer.tenantId;
    const observationId = tenantFilter(
      mockDb.staffObservations,
      tenantId,
      ctx.url,
      "observationId",
    );
    const appraisalReviewId = tenantFilter(
      mockDb.appraisalReviews,
      tenantId,
      ctx.url,
      "appraisalReviewId",
    );
    const rows = ofTenant(mockDb.appraisalAiSuggestions, tenantId).filter(
      (row) =>
        (observationId === null || row.observationId === observationId) &&
        (appraisalReviewId === null || row.appraisalReviewId === appraisalReviewId),
    );
    return list(ctx, rows, pageSchema(AppraisalAiSuggestionSchema));
  }),
];
