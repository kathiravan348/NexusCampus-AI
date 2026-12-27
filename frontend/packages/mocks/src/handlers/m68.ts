import {
  EmployerReviewSchema,
  IdSchema,
  InternshipHoursSchema,
  InternshipKindSchema,
  InternshipSchema,
  InternshipStatusSchema,
  LogbookEntrySchema,
  LogbookEntryStatusSchema,
  LogbookSummaryDecisionSchema,
  LogbookSummarySchema,
  pageSchema,
} from "@nexus/contracts";
import { ApiFailure, ofTenant, tenantDate, type Viewer } from "../context";
import { mockDb } from "../db";
import { ownLearnerIds } from "./m37";
import { found, get, list, sorted, newest, namedIn } from "./route";
import { json } from "./write";

const READ = { module: "M68", permission: "m68.internship.read" } as const;
const canManage = (viewer: Viewer) => viewer.permissions.has("m68.internship.manage");

export function mentoredIds(viewer: Viewer): Set<string> {
  const today = tenantDate(viewer.tenantId);
  const staff = ofTenant(mockDb.roleProfiles, viewer.tenantId).find(
    (row) =>
      row.personId === viewer.personId &&
      row.kind === "staff" &&
      row.status === "active" &&
      row.effectiveFrom <= today &&
      (row.effectiveTo === null || row.effectiveTo >= today),
  );
  return new Set(
    ofTenant(mockDb.internships, viewer.tenantId)
      .filter((row) => row.mentorStaffProfileId === staff?.id)
      .map((row) => row.id),
  );
}

export function ownIds(viewer: Viewer): Set<string> {
  const own = ownLearnerIds(viewer);
  // M68 is learner-only, including for viewers who also have guardian relationships.
  const self = new Set(
    ofTenant(mockDb.learners, viewer.tenantId)
      .filter((row) => row.personId === viewer.personId && own.has(row.id))
      .map((row) => row.id),
  );
  return new Set(
    ofTenant(mockDb.internships, viewer.tenantId)
      .filter((row) => self.has(row.learnerId))
      .map((row) => row.id),
  );
}

function scopedInternship(viewer: Viewer, id: string) {
  const mentored = mentoredIds(viewer);
  const own = ownIds(viewer);
  return found(
    ofTenant(mockDb.internships, viewer.tenantId).find(
      (row) => row.id === id && (canManage(viewer) || mentored.has(id) || own.has(id)),
    ),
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

export const m68Handlers = [
  get("/internships", READ, (ctx) => {
    const { viewer } = ctx;
    const status = filterValue(ctx.url, "status", InternshipStatusSchema);
    const kind = filterValue(ctx.url, "kind", InternshipKindSchema);
    const manage = canManage(viewer);
    const mentored = mentoredIds(viewer);
    const own = ownIds(viewer);
    const rows = ofTenant(mockDb.internships, viewer.tenantId)
      .filter(
        (row) =>
          (status === null || row.status === status) &&
          (kind === null || row.kind === kind) &&
          (manage || mentored.has(row.id) || own.has(row.id)),
      )
      .sort((a, b) => b.startsOn.localeCompare(a.startsOn));
    return list(
      ctx,
      sorted(
        rows.filter(namedIn(ctx.url)),
        newest((row) => row.startsOn),
      ),
      pageSchema(InternshipSchema),
    );
  }),
  get("/internships/:id/hours", READ, (ctx) => {
    const row = scopedInternship(ctx.viewer, ctx.params["id"] ?? "");
    const total = (status: "approved" | "submitted") =>
      ofTenant(mockDb.logbookEntries, ctx.viewer.tenantId)
        .filter((entry) => entry.internshipId === row.id && entry.status === status)
        .reduce((sum, entry) => sum + entry.hours, 0);
    return json(
      InternshipHoursSchema.parse({
        internshipId: row.id,
        requiredHours: row.requiredHours,
        approvedHours: total("approved"),
        submittedHours: total("submitted"),
      }),
    );
  }),
  get("/logbook-entries", READ, (ctx) => {
    const { viewer } = ctx;
    const internshipId = filterValue(ctx.url, "internshipId", IdSchema);
    const status = filterValue(ctx.url, "status", LogbookEntryStatusSchema);
    if (internshipId !== null) scopedInternship(viewer, internshipId);
    const manage = canManage(viewer);
    const mentored = mentoredIds(viewer);
    const own = ownIds(viewer);
    const rows = ofTenant(mockDb.logbookEntries, viewer.tenantId).filter(
      (row) =>
        (internshipId === null || row.internshipId === internshipId) &&
        (status === null || row.status === status) &&
        (own.has(row.internshipId) ||
          (row.status !== "draft" && (manage || mentored.has(row.internshipId)))),
    );
    return list(
      ctx,
      sorted(
        rows,
        newest((row) => row.weekStarting),
      ),
      pageSchema(LogbookEntrySchema),
    );
  }),
  get("/employer-reviews", READ, (ctx) => {
    const { viewer } = ctx;
    const internshipId = filterValue(ctx.url, "internshipId", IdSchema);
    if (internshipId !== null) scopedInternship(viewer, internshipId);
    const manage = canManage(viewer);
    const mentored = mentoredIds(viewer);
    const own = ownIds(viewer);
    const rows = ofTenant(mockDb.employerReviews, viewer.tenantId)
      .filter(
        (row) =>
          (internshipId === null || row.internshipId === internshipId) &&
          (manage || mentored.has(row.internshipId) || own.has(row.internshipId)),
      )
      .sort((a, b) => Number(a.stage === "final") - Number(b.stage === "final"));
    return list(ctx, rows, pageSchema(EmployerReviewSchema));
  }),
  get("/logbook-summaries", READ, (ctx) => {
    const { viewer } = ctx;
    const internshipId = filterValue(ctx.url, "internshipId", IdSchema);
    const decision = filterValue(ctx.url, "decision", LogbookSummaryDecisionSchema);
    if (internshipId !== null) scopedInternship(viewer, internshipId);
    const manage = canManage(viewer);
    const mentored = mentoredIds(viewer);
    const rows = ofTenant(mockDb.logbookSummaries, viewer.tenantId)
      .filter(
        (row) =>
          (internshipId === null || row.internshipId === internshipId) &&
          (decision === null || row.decision === decision) &&
          (manage || mentored.has(row.internshipId)),
      )
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
    return list(ctx, rows, pageSchema(LogbookSummarySchema));
  }),
];
