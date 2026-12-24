import {
  ApplicantSchema,
  CvScreeningSuggestionSchema,
  InterviewSchema,
  JobPostSchema,
  OfferSchema,
  OnboardingTaskSchema,
  PositionSchema,
  StaffMemberSchema,
  StaffEmploymentSchema,
  pageSchema,
} from "@nexus/contracts";
import { ApiFailure, ofTenant } from "../context";
import { mockDb } from "../db";
import { allowedAt } from "./m02Granting";
import { found, get, list, ok, param } from "./route";

const STAFF = { module: "M47", permission: "m47.staff.read" } as const;
const RECRUITMENT = { module: "M47", permission: "m47.recruitment.read" } as const;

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

export const m47Handlers = [
  get("/positions", STAFF, (ctx) =>
    list(ctx, ofTenant(mockDb.positions, ctx.viewer.tenantId), pageSchema(PositionSchema)),
  ),
  get("/staff-members", STAFF, (ctx) => {
    const { viewer } = ctx;
    const nameOf = (id: string) => mockDb.people.find((row) => row.id === id)?.legalName ?? id;
    const rows = ofTenant(mockDb.roleProfiles, viewer.tenantId)
      .filter(
        (row) =>
          row.kind === "staff" &&
          allowedAt(viewer, STAFF.permission, row.institutionId, row.campusId),
      )
      .map((row) => ({
        staffProfileId: row.id,
        name: nameOf(row.personId),
        institutionId: row.institutionId,
        campusId: row.campusId,
        effectiveFrom: row.effectiveFrom,
        effectiveTo: row.effectiveTo,
        status: row.status,
        staffEmploymentId:
          mockDb.staffEmployments.find((item) => item.staffProfileId === row.id)?.id ?? null,
      }))
      .sort((a, b) => a.name.localeCompare(b.name));
    return list(ctx, rows, pageSchema(StaffMemberSchema));
  }),
  get("/staff-employments", STAFF, (ctx) =>
    list(
      ctx,
      ofTenant(mockDb.staffEmployments, ctx.viewer.tenantId),
      pageSchema(StaffEmploymentSchema),
    ),
  ),
  get("/staff-employments/:id", STAFF, (ctx) => {
    const row = found(
      ofTenant(mockDb.staffEmployments, ctx.viewer.tenantId).find(
        (item) => item.id === ctx.params["id"],
      ),
    );
    return ok(StaffEmploymentSchema, row);
  }),
  get("/onboarding-tasks", STAFF, (ctx) => {
    const staffEmploymentId = tenantFilter(
      mockDb.staffEmployments,
      ctx.viewer.tenantId,
      ctx.url,
      "staffEmploymentId",
    );
    const rows = ofTenant(mockDb.onboardingTasks, ctx.viewer.tenantId).filter(
      (row) => staffEmploymentId === null || row.staffEmploymentId === staffEmploymentId,
    );
    return list(ctx, rows, pageSchema(OnboardingTaskSchema));
  }),
  get("/job-posts", RECRUITMENT, (ctx) =>
    list(ctx, ofTenant(mockDb.jobPosts, ctx.viewer.tenantId), pageSchema(JobPostSchema)),
  ),
  get("/job-posts/:id", RECRUITMENT, (ctx) => {
    const row = found(
      ofTenant(mockDb.jobPosts, ctx.viewer.tenantId).find((item) => item.id === ctx.params["id"]),
    );
    return ok(JobPostSchema, row);
  }),
  get("/applicants", RECRUITMENT, (ctx) => {
    const jobPostId = tenantFilter(mockDb.jobPosts, ctx.viewer.tenantId, ctx.url, "jobPostId");
    const rows = ofTenant(mockDb.applicants, ctx.viewer.tenantId).filter(
      (row) => jobPostId === null || row.jobPostId === jobPostId,
    );
    return list(ctx, rows, pageSchema(ApplicantSchema));
  }),
  get("/applicants/:id", RECRUITMENT, (ctx) => {
    const row = found(
      ofTenant(mockDb.applicants, ctx.viewer.tenantId).find((item) => item.id === ctx.params["id"]),
    );
    return ok(ApplicantSchema, row);
  }),
  get("/interviews", RECRUITMENT, (ctx) => {
    const applicantId = tenantFilter(
      mockDb.applicants,
      ctx.viewer.tenantId,
      ctx.url,
      "applicantId",
    );
    const rows = ofTenant(mockDb.interviews, ctx.viewer.tenantId).filter(
      (row) => applicantId === null || row.applicantId === applicantId,
    );
    return list(ctx, rows, pageSchema(InterviewSchema));
  }),
  get("/offers", RECRUITMENT, (ctx) => {
    const applicantId = tenantFilter(
      mockDb.applicants,
      ctx.viewer.tenantId,
      ctx.url,
      "applicantId",
    );
    const rows = ofTenant(mockDb.offers, ctx.viewer.tenantId).filter(
      (row) => applicantId === null || row.applicantId === applicantId,
    );
    return list(ctx, rows, pageSchema(OfferSchema));
  }),
  get("/cv-screening-suggestions", RECRUITMENT, (ctx) => {
    const applicantId = tenantFilter(
      mockDb.applicants,
      ctx.viewer.tenantId,
      ctx.url,
      "applicantId",
    );
    const rows = ofTenant(mockDb.cvScreeningSuggestions, ctx.viewer.tenantId).filter(
      (row) => applicantId === null || row.applicantId === applicantId,
    );
    return list(ctx, rows, pageSchema(CvScreeningSuggestionSchema));
  }),
];
