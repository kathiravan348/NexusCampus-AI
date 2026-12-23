import {
  EsgCarbonReportSchema,
  EsgReportDraftDecisionInputSchema,
  EsgReportDraftSuggestionSchema,
  EsgReportInputSchema,
  EsgReportTextInputSchema,
  type EsgActivity,
  type EsgCarbonReport,
  type EsgCarbonReportLine,
  type EsgReportInput,
} from "@nexus/contracts";
import { ApiFailure, ofTenant, type Viewer } from "../context";
import { mockDb } from "../db";
import { checkInstitution, checkPast, MANAGE } from "./m81-writes";
import { onlineWrite, ownRow, replaceRow, type OnlineWriteResult } from "./online-write";
import { newId } from "./write";

/** M81 making, approving and withdrawing carbon reports (NEX-772, D278). The server alone calculates numbers. */
const APPROVE = { module: "M81", permission: "m81.reports.approve" } as const;

const round = (value: number) => Math.round(value * 100) / 100;

/** The own factor valid on `day`, or else the platform's. */
function factorOn(tenantId: string, activity: EsgActivity, day: string) {
  const valid = mockDb.esgFactors.filter(
    (row) =>
      row.activity === activity &&
      row.validFrom <= day &&
      (row.validTo === null || row.validTo >= day),
  );
  return (
    valid.find((row) => row.tenantId === tenantId) ?? valid.find((row) => row.tenantId === null)
  );
}

/** Usage whose whole period lies in the report's, per activity; nothing to count or a missing factor → 409. */
function calculate(viewer: Viewer, report: EsgReportInput): EsgCarbonReportLine[] {
  const totals = new Map<EsgActivity, number>();
  for (const row of ofTenant(mockDb.esgRecords, viewer.tenantId)) {
    const counts =
      (report.institutionId === null || row.institutionId === report.institutionId) &&
      row.periodStart >= report.periodStart &&
      row.periodEnd <= report.periodEnd;
    if (counts) totals.set(row.activity, (totals.get(row.activity) ?? 0) + row.quantity);
  }
  if (totals.size === 0) throw new ApiFailure("conflict");
  return [...totals].map(([activity, quantity]) => {
    const factor = factorOn(viewer.tenantId, activity, report.periodStart);
    if (!factor) throw new ApiFailure("conflict");
    const kgCo2e = round(quantity * factor.kgCo2ePerUnit);
    return { activity, quantity, unit: factor.unit, factorId: factor.id, kgCo2e };
  });
}

const totalOf = (lines: readonly EsgCarbonReportLine[]) =>
  round(lines.reduce((sum, line) => sum + line.kgCo2e, 0));

const asText = (lines: readonly EsgCarbonReportLine[]) =>
  lines
    .map((line) => `${line.activity}:${line.quantity}:${line.factorId}:${line.kgCo2e}`)
    .sort()
    .join("|");

function changeReport(
  old: EsgCarbonReport,
  values: Partial<EsgCarbonReport>,
  also: () => void = () => undefined,
): OnlineWriteResult {
  const row = EsgCarbonReportSchema.parse({ ...old, ...values });
  return {
    row,
    targetType: "esgCarbonReport",
    fields: Object.keys(values),
    apply: () => {
      mockDb.esgReports = replaceRow(mockDb.esgReports, row);
      also();
    },
  };
}

function ownDraft(viewer: Viewer, id: string): EsgCarbonReport {
  const report = ownRow(mockDb.esgReports, viewer, id);
  if (report.status !== "draft") throw new ApiFailure("conflict");
  return report;
}

export const m81ReportHandlers = [
  onlineWrite("post", "/esg-carbon-reports", MANAGE, ({ viewer, now, input }) => {
    const values = input(EsgReportInputSchema);
    if (values.institutionId !== null) checkInstitution(viewer, values.institutionId);
    checkPast(viewer, values.periodEnd);
    const exists = ofTenant(mockDb.esgReports, viewer.tenantId).some(
      (old) =>
        old.status !== "withdrawn" &&
        old.institutionId === values.institutionId &&
        old.periodStart === values.periodStart &&
        old.periodEnd === values.periodEnd,
    );
    if (exists) throw new ApiFailure("conflict");
    const lines = calculate(viewer, values);
    const row = EsgCarbonReportSchema.parse({
      ...values,
      id: newId("esg-report"),
      tenantId: viewer.tenantId,
      lines,
      totalKgCo2e: totalOf(lines),
      narrative: null,
      status: "draft",
      approvedByStaffProfileId: null,
      approvedAt: null,
      createdAt: now,
    });
    return {
      row,
      status: 201,
      targetType: "esgCarbonReport",
      fields: [...Object.keys(values), "lines", "totalKgCo2e"],
      apply: () => {
        mockDb.esgReports.push(row);
      },
    };
  }),
  onlineWrite("patch", "/esg-carbon-reports/:id", MANAGE, ({ viewer, id, input }) => {
    const { narrative } = input(EsgReportTextInputSchema);
    return changeReport(ownDraft(viewer, id), { narrative });
  }),
  onlineWrite("delete", "/esg-carbon-reports/:id", MANAGE, ({ viewer, id }) => {
    const row = ownDraft(viewer, id);
    return {
      row,
      targetType: "esgCarbonReport",
      fields: ["removed"],
      apply: () => {
        mockDb.esgReports = mockDb.esgReports.filter((old) => old.id !== id);
        mockDb.esgReportDrafts = mockDb.esgReportDrafts.filter((old) => old.reportId !== id);
      },
    };
  }),
  onlineWrite("post", "/esg-carbon-reports/:id/approve", APPROVE, (ctx) => {
    const old = ownDraft(ctx.viewer, ctx.id);
    // The entries or a factor may have changed since: then the report must be made again.
    if (asText(calculate(ctx.viewer, old)) !== asText(old.lines)) throw new ApiFailure("conflict");
    return changeReport(old, {
      status: "approved",
      approvedByStaffProfileId: ctx.staffId,
      approvedAt: ctx.now,
    });
  }),
  onlineWrite("post", "/esg-carbon-reports/:id/withdraw", APPROVE, ({ viewer, id }) => {
    const old = ownRow(mockDb.esgReports, viewer, id);
    if (old.status !== "approved") throw new ApiFailure("conflict");
    return changeReport(old, { status: "withdrawn" });
  }),
  onlineWrite("post", "/esg-report-drafts/:id/decision", MANAGE, (ctx) => {
    const { decision } = ctx.input(EsgReportDraftDecisionInputSchema);
    const old = ownRow(mockDb.esgReportDrafts, ctx.viewer, ctx.id);
    if (old.decision !== "pending") throw new ApiFailure("conflict");
    const row = EsgReportDraftSuggestionSchema.parse({
      ...old,
      decision,
      decidedByStaffProfileId: ctx.staffId,
      decidedAt: ctx.now,
    });
    const report =
      decision === "accepted"
        ? EsgCarbonReportSchema.parse({
            ...ownDraft(ctx.viewer, old.reportId),
            narrative: old.proposedNarrative,
          })
        : null;
    return {
      row,
      targetType: "esgReportDraft",
      fields: [
        "decision",
        "decidedByStaffProfileId",
        "decidedAt",
        ...(report ? ["narrative"] : []),
      ],
      apply: () => {
        mockDb.esgReportDrafts = replaceRow(mockDb.esgReportDrafts, row);
        if (report) mockDb.esgReports = replaceRow(mockDb.esgReports, report);
      },
    };
  }),
];
