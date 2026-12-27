import {
  BankPaymentFileSchema,
  PayRunSchema,
  PayrollAnomalyFlagSchema,
  PayrollRulePackSchema,
  PayslipSchema,
  SalaryStructureSchema,
  StatutoryFilingSchema,
  pageSchema,
  type Payslip,
} from "@nexus/contracts";
import { ApiFailure, ofTenant, type Viewer } from "../context";
import { mockDb } from "../db";
import { found, get, list, newest, ok, param } from "./route";

const PAYROLL = { module: "M48", permission: "m48.payroll.read" } as const;
const FILING = { module: "M48", permission: ["m48.payroll.read", "m48.filing.manage"] } as const;
const PAYSLIP = { module: "M48", permission: ["m48.payroll.read", "m48.payslip.read"] } as const;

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

function ownStaffProfileId(viewer: Viewer): string | null {
  return (
    ofTenant(mockDb.roleProfiles, viewer.tenantId).find(
      (profile) => profile.kind === "staff" && profile.personId === viewer.personId,
    )?.id ?? null
  );
}

function canReadAllPayroll(viewer: Viewer): boolean {
  return viewer.permissions.has("m48.payroll.read");
}

function payslipOwnerStaffProfileId(slip: Payslip, tenantId: string): string | null {
  return (
    ofTenant(mockDb.staffEmployments, tenantId).find(
      (employment) => employment.id === slip.staffEmploymentId,
    )?.staffProfileId ?? null
  );
}

export const m48Handlers = [
  get("/payroll-rule-packs", PAYROLL, (ctx) =>
    list(ctx, mockDb.payrollRulePacks, pageSchema(PayrollRulePackSchema)),
  ),
  get("/salary-structures", PAYROLL, (ctx) => {
    const staffEmploymentId = tenantFilter(
      mockDb.staffEmployments,
      ctx.viewer.tenantId,
      ctx.url,
      "staffEmploymentId",
    );
    const rows = ofTenant(mockDb.salaryStructures, ctx.viewer.tenantId).filter(
      (row) => staffEmploymentId === null || row.staffEmploymentId === staffEmploymentId,
    );
    return list(ctx, rows, pageSchema(SalaryStructureSchema));
  }),
  get("/pay-runs", PAYROLL, (ctx) =>
    list(
      ctx,
      [...ofTenant(mockDb.payRuns, ctx.viewer.tenantId)].sort(newest((row) => row.payDate)),
      pageSchema(PayRunSchema),
    ),
  ),
  get("/pay-runs/:id", PAYROLL, (ctx) => {
    const row = found(
      ofTenant(mockDb.payRuns, ctx.viewer.tenantId).find((item) => item.id === ctx.params["id"]),
    );
    return ok(PayRunSchema, row);
  }),
  get("/payslips", PAYSLIP, (ctx) => {
    const tenantId = ctx.viewer.tenantId;
    const payRunId = tenantFilter(mockDb.payRuns, tenantId, ctx.url, "payRunId");
    const requestedStaff = param(ctx.url, "staffProfileId");
    const payDates = new Map(mockDb.payRuns.map((run) => [run.id, run.payDate]));
    const tenantRows = ofTenant(mockDb.payslips, tenantId)
      .filter((row) => payRunId === null || row.payRunId === payRunId)
      .sort(newest((row) => payDates.get(row.payRunId) ?? ""));

    if (canReadAllPayroll(ctx.viewer)) {
      if (requestedStaff === null) return list(ctx, tenantRows, pageSchema(PayslipSchema));
      const exists = ofTenant(mockDb.roleProfiles, tenantId).some(
        (profile) => profile.kind === "staff" && profile.id === requestedStaff,
      );
      if (!exists) throw new ApiFailure("not_found");
      const rows = tenantRows.filter(
        (row) => payslipOwnerStaffProfileId(row, tenantId) === requestedStaff,
      );
      return list(ctx, rows, pageSchema(PayslipSchema));
    }

    const ownId = ownStaffProfileId(ctx.viewer);
    if (requestedStaff !== null && (ownId === null || requestedStaff !== ownId)) {
      throw new ApiFailure("not_found");
    }
    if (ownId === null) return list(ctx, [], pageSchema(PayslipSchema));
    const rows = tenantRows.filter(
      (row) => row.publishedAt !== null && payslipOwnerStaffProfileId(row, tenantId) === ownId,
    );
    return list(ctx, rows, pageSchema(PayslipSchema));
  }),
  get("/payslips/:id", PAYSLIP, (ctx) => {
    const tenantId = ctx.viewer.tenantId;
    const row = found(
      ofTenant(mockDb.payslips, tenantId).find((item) => item.id === ctx.params["id"]),
    );
    if (!canReadAllPayroll(ctx.viewer)) {
      const ownId = ownStaffProfileId(ctx.viewer);
      const ownerId = payslipOwnerStaffProfileId(row, tenantId);
      if (ownId === null || ownerId !== ownId || row.publishedAt === null) {
        throw new ApiFailure("not_found");
      }
    }
    return ok(PayslipSchema, row);
  }),
  get("/statutory-filings", FILING, (ctx) =>
    list(
      ctx,
      [...ofTenant(mockDb.statutoryFilings, ctx.viewer.tenantId)].sort(
        newest((row) => row.periodEnd),
      ),
      pageSchema(StatutoryFilingSchema),
    ),
  ),
  get("/bank-payment-files", PAYROLL, (ctx) => {
    const payRunId = tenantFilter(mockDb.payRuns, ctx.viewer.tenantId, ctx.url, "payRunId");
    const rows = ofTenant(mockDb.bankPaymentFiles, ctx.viewer.tenantId)
      .filter((row) => payRunId === null || row.payRunId === payRunId)
      .sort(newest((row) => row.createdAt));
    return list(ctx, rows, pageSchema(BankPaymentFileSchema));
  }),
  get("/payroll-anomaly-flags", PAYROLL, (ctx) => {
    const payRunId = tenantFilter(mockDb.payRuns, ctx.viewer.tenantId, ctx.url, "payRunId");
    const rows = ofTenant(mockDb.payrollAnomalyFlags, ctx.viewer.tenantId).filter(
      (row) => payRunId === null || row.payRunId === payRunId,
    );
    return list(ctx, rows, pageSchema(PayrollAnomalyFlagSchema));
  }),
];
