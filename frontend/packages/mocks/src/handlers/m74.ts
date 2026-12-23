import {
  DashboardSchema,
  DatasetSchema,
  NlReportDraftSchema,
  ReportDefinitionSchema,
  ReportRunSchema,
  ReportScheduleSchema,
  pageSchema,
  type Dataset,
  type ReportDefinition,
} from "@nexus/contracts";
import { ApiFailure, entitled, ofTenant, tenantDate, type Viewer } from "../context";
import { mockDb } from "../db";
import { get, list, param } from "./route";

/**
 * M74 reporting read handlers (NEX-755, D216 rule 3, D239). Everything follows the viewer's own rights in the source
 * module: a dataset they cannot read hides its reports, runs, schedules, tiles and drafts, even from the owner.
 */

const READ = { module: "M74", permission: "m74.reports.read" } as const;
const SCHEDULES = { module: "M74", permission: "m74.schedules.manage" } as const;
const DRAFTS = { module: "M74", permission: "m74.reports.manage" } as const;

type Shareable = Pick<
  ReportDefinition,
  "tenantId" | "ownerStaffProfileId" | "visibility" | "sharedRoleIds"
>;
type ReportShape = Pick<
  ReportDefinition,
  "datasetCode" | "columns" | "filters" | "aggregates" | "sort"
>;

function oneOf<T extends string>(url: URL, key: string, options: readonly T[]): T | null {
  const value = param(url, key);
  if (value === null) return null;
  const known = options.find((option) => option === value);
  if (known === undefined) {
    throw new ApiFailure("invalid_request", [{ path: key, message: "Unknown value" }]);
  }
  return known;
}

/** The second right that opens a `restricted` field; without one it is hidden from everyone (D239, D284). */
const RESTRICTED: Readonly<Record<string, string>> = {
  "fee_collections.feesOutstandingMinor": "m18.fees.manage",
};

/** Datasets the viewer may read, without the `restricted` fields that are closed to them. */
export function visibleDatasets(viewer: Viewer): Dataset[] {
  return mockDb.biDatasets
    .filter(
      (row) => viewer.permissions.has(row.permission) && entitled(viewer.tenantId, row.moduleId),
    )
    .map((row) => ({
      ...row,
      fields: row.fields.filter(({ key, sensitivity }) => {
        const right = RESTRICTED[`${row.code}.${key}`];
        return (
          sensitivity !== "restricted" || (right !== undefined && viewer.permissions.has(right))
        );
      }),
    }));
}

/** Staff profiles and roles the viewer holds today. */
function identityOf(viewer: Viewer) {
  const today = tenantDate(viewer.tenantId);
  const current = (row: { effectiveFrom: string; effectiveTo: string | null }) =>
    row.effectiveFrom <= today && (row.effectiveTo === null || row.effectiveTo >= today);
  return {
    staffIds: new Set(
      ofTenant(mockDb.roleProfiles, viewer.tenantId)
        .filter(
          (row) =>
            row.kind === "staff" &&
            row.personId === viewer.personId &&
            row.status === "active" &&
            current(row),
        )
        .map((row) => row.id),
    ),
    roleIds: new Set(
      ofTenant(mockDb.roleAssignments, viewer.tenantId)
        .filter((row) => row.userId === viewer.userId && current(row))
        .map((row) => row.roleId),
    ),
  };
}

export function scopeOf(viewer: Viewer) {
  const { staffIds, roleIds } = identityOf(viewer);
  const fields = new Map(
    visibleDatasets(viewer).map((row) => [row.code, new Set(row.fields.map((f) => f.key))]),
  );
  const mayOpen = (row: Shareable) =>
    staffIds.has(row.ownerStaffProfileId) ||
    (row.visibility === "shared" && row.sharedRoleIds.some((id) => roleIds.has(id)));
  const mayQuery = (row: ReportShape) => {
    const known = fields.get(row.datasetCode);
    const used = [
      ...row.columns,
      ...[...row.filters, ...row.aggregates, ...row.sort].map(({ field }) => field),
    ];
    return known !== undefined && used.every((key) => known.has(key));
  };
  const reports = ofTenant(mockDb.reportDefinitions, viewer.tenantId).filter(
    (row) => mayOpen(row) && mayQuery(row),
  );
  return { staffIds, mayOpen, mayQuery, reports, reportIds: new Set(reports.map((r) => r.id)) };
}

/** A report filter must name a report the viewer may see: any other id → 404. */
function reportFilter(reportIds: ReadonlySet<string>, url: URL): string | null {
  const id = param(url, "reportId");
  if (id !== null && !reportIds.has(id)) throw new ApiFailure("not_found");
  return id;
}

export const m74Handlers = [
  get("/report-datasets", READ, (ctx) =>
    list(ctx, visibleDatasets(ctx.viewer), pageSchema(DatasetSchema)),
  ),
  get("/report-definitions", READ, (ctx) => {
    const datasetCode = param(ctx.url, "datasetCode");
    if (
      datasetCode !== null &&
      !visibleDatasets(ctx.viewer).some((row) => row.code === datasetCode)
    ) {
      throw new ApiFailure("not_found");
    }
    const rows = scopeOf(ctx.viewer).reports.filter(
      (row) => datasetCode === null || row.datasetCode === datasetCode,
    );
    return list(ctx, rows, pageSchema(ReportDefinitionSchema));
  }),
  get("/report-runs", READ, (ctx) => {
    const { staffIds, reportIds } = scopeOf(ctx.viewer);
    const reportId = reportFilter(reportIds, ctx.url);
    const status = oneOf(ctx.url, "status", ["queued", "running", "succeeded", "failed"]);
    const mayExport = ctx.viewer.permissions.has("m74.reports.export");
    const rows = ofTenant(mockDb.reportRuns, ctx.viewer.tenantId).filter(
      (row) =>
        staffIds.has(row.requestedByStaffProfileId) &&
        reportIds.has(row.reportId) &&
        (row.format === "screen" || mayExport) &&
        (reportId === null || row.reportId === reportId) &&
        (status === null || row.status === status),
    );
    return list(ctx, rows, pageSchema(ReportRunSchema));
  }),
  get("/report-dashboards", READ, (ctx) => {
    const { mayOpen, reportIds } = scopeOf(ctx.viewer);
    const rows = ofTenant(mockDb.dashboards, ctx.viewer.tenantId)
      .filter(mayOpen)
      .map((row) => ({ ...row, tiles: row.tiles.filter((tile) => reportIds.has(tile.reportId)) }));
    return list(ctx, rows, pageSchema(DashboardSchema));
  }),
  get("/report-schedules", SCHEDULES, (ctx) => {
    const { reportIds } = scopeOf(ctx.viewer);
    const reportId = reportFilter(reportIds, ctx.url);
    const rows = ofTenant(mockDb.reportSchedules, ctx.viewer.tenantId).filter(
      (row) => reportIds.has(row.reportId) && (reportId === null || row.reportId === reportId),
    );
    return list(ctx, rows, pageSchema(ReportScheduleSchema));
  }),
  get("/report-drafts", DRAFTS, (ctx) => {
    const { mayQuery } = scopeOf(ctx.viewer);
    const decision = oneOf(ctx.url, "decision", ["pending", "accepted", "edited", "rejected"]);
    const rows = ofTenant(mockDb.nlReportDrafts, ctx.viewer.tenantId).filter(
      (row) =>
        mayQuery({ ...row.draft, datasetCode: row.datasetCode }) &&
        (decision === null || row.decision === decision),
    );
    return list(ctx, rows, pageSchema(NlReportDraftSchema));
  }),
];
