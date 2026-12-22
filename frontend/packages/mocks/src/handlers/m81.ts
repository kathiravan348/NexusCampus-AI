import {
  EsgActivitySchema,
  EsgCarbonReportSchema,
  EsgCategorySchema,
  EsgEmissionFactorSchema,
  EsgReportDraftSuggestionSchema,
  EsgResourceRecordSchema,
  pageSchema,
} from "@nexus/contracts";
import { ApiFailure, can, ofTenant } from "../context";
import { mockDb } from "../db";
import { get, list, param, type RouteContext } from "./route";

/**
 * M81 sustainability read handlers (NEX-762, D216 rules 1 and 2, D247). Someone who may only read sees approved
 * reports only. A factor without a tenant is the platform's; a tenant's own factor never leaves that tenant.
 */

const EDIT = ["m81.sustainability.manage", "m81.reports.approve"] as const;
const READ = { module: "M81", permission: ["m81.sustainability.read", ...EDIT] } as const;
const DRAFTS = { module: "M81", permission: EDIT } as const;

function oneOf<T extends string>(url: URL, key: string, options: readonly T[]): T | null {
  const value = param(url, key);
  if (value === null) return null;
  const known = options.find((option) => option === value);
  if (known === undefined) {
    throw new ApiFailure("invalid_request", [{ path: key, message: "Unknown value" }]);
  }
  return known;
}

function visibleReports({ viewer }: RouteContext) {
  const edit = EDIT.some((code) => can(viewer.userId, code));
  return ofTenant(mockDb.esgReports, viewer.tenantId).filter(
    (row) => edit || row.status === "approved",
  );
}

export const m81Handlers = [
  get("/esg-resource-records", READ, (ctx) => {
    const category = oneOf(ctx.url, "category", EsgCategorySchema.options);
    const rows = ofTenant(mockDb.esgRecords, ctx.viewer.tenantId).filter(
      (row) => category === null || row.category === category,
    );
    return list(ctx, rows, pageSchema(EsgResourceRecordSchema));
  }),
  get("/esg-emission-factors", READ, (ctx) => {
    const activity = oneOf(ctx.url, "activity", EsgActivitySchema.options);
    const rows = mockDb.esgFactors.filter(
      (row) =>
        (row.tenantId === null || row.tenantId === ctx.viewer.tenantId) &&
        (activity === null || row.activity === activity),
    );
    return list(ctx, rows, pageSchema(EsgEmissionFactorSchema));
  }),
  get("/esg-carbon-reports", READ, (ctx) => {
    const status = oneOf(ctx.url, "status", EsgCarbonReportSchema.shape.status.options);
    const rows = visibleReports(ctx)
      .filter((row) => status === null || row.status === status)
      .sort((a, b) => b.periodStart.localeCompare(a.periodStart));
    return list(ctx, rows, pageSchema(EsgCarbonReportSchema));
  }),
  get("/esg-report-drafts", DRAFTS, (ctx) => {
    const reportId = param(ctx.url, "reportId");
    if (reportId !== null && !visibleReports(ctx).some((row) => row.id === reportId)) {
      throw new ApiFailure("not_found");
    }
    const decision = oneOf(
      ctx.url,
      "decision",
      EsgReportDraftSuggestionSchema.shape.decision.options,
    );
    const rows = ofTenant(mockDb.esgReportDrafts, ctx.viewer.tenantId).filter(
      (row) =>
        (reportId === null || row.reportId === reportId) &&
        (decision === null || row.decision === decision),
    );
    return list(ctx, rows, pageSchema(EsgReportDraftSuggestionSchema));
  }),
];
