import {
  NlReportDraftSchema,
  ReportDefinitionSchema,
  ReportDraftDecisionInputSchema,
  ReportResultSchema,
  ReportRunSchema,
  ReportScheduleSchema,
  ReportScheduleStatusInputSchema,
  REPORT_RESULT_ROWS,
} from "@nexus/contracts";
import { ApiFailure } from "../context";
import { mockDb } from "../db";
import { biRows } from "../fixtures/bi-rows";
import { newId } from "./write";
import { scopeOf, visibleDatasets } from "./m74";
import { onlineWrite, ownRow, replaceRow } from "./online-write";
import { runReport } from "./report-engine";
import { nextRunAt } from "./schedule-time";

/** M74 writes (NEX-764, NEX-775; D262, D263): AI drafts, pausing schedules, running a report. What a viewer may not see is 404 here too. */
const DRAFTS = { module: "M74", permission: "m74.reports.manage" } as const;
const SCHEDULES = { module: "M74", permission: "m74.schedules.manage" } as const;
const RUN = { module: "M74", permission: "m74.reports.run" } as const;

export const m74WriteHandlers = [
  onlineWrite("post", "/report-drafts/:id/decision", DRAFTS, (ctx) => {
    const old = ownRow(mockDb.nlReportDrafts, ctx.viewer, ctx.id);
    if (!scopeOf(ctx.viewer).mayQuery({ ...old.draft, datasetCode: old.datasetCode })) {
      throw new ApiFailure("not_found");
    }
    const input = ctx.input(ReportDraftDecisionInputSchema);
    if (old.decision !== "pending") throw new ApiFailure("conflict");
    const row = NlReportDraftSchema.parse({
      ...old,
      decision: input.decision,
      decidedByStaffProfileId: ctx.staffId,
      decidedAt: ctx.now,
    });
    const report =
      input.decision === "accepted"
        ? ReportDefinitionSchema.parse({
            ...old.draft,
            id: newId("report"),
            tenantId: old.tenantId,
            ownerStaffProfileId: ctx.staffId,
            name: input.name,
            datasetCode: old.datasetCode,
            visibility: "private",
            sharedRoleIds: [],
            createdAt: ctx.now,
            updatedAt: ctx.now,
          })
        : null;
    return {
      row,
      targetType: "reportDraft",
      fields: ["decision", "decidedByStaffProfileId", "decidedAt", ...(report ? ["report"] : [])],
      apply: () => {
        mockDb.nlReportDrafts = replaceRow(mockDb.nlReportDrafts, row);
        if (report) mockDb.reportDefinitions = [...mockDb.reportDefinitions, report];
      },
    };
  }),
  onlineWrite("post", "/report-schedules/:id/status", SCHEDULES, (ctx) => {
    const old = ownRow(mockDb.reportSchedules, ctx.viewer, ctx.id);
    if (!scopeOf(ctx.viewer).reportIds.has(old.reportId)) throw new ApiFailure("not_found");
    const { active } = ctx.input(ReportScheduleStatusInputSchema);
    if (old.active === active) throw new ApiFailure("conflict");
    const row = ReportScheduleSchema.parse({
      ...old,
      active,
      nextRunAt: active ? nextRunAt(old, ctx.now) : null,
    });
    return {
      row,
      targetType: "reportSchedule",
      fields: ["active", "nextRunAt"],
      apply: () => {
        mockDb.reportSchedules = replaceRow(mockDb.reportSchedules, row);
      },
    };
  }),
  onlineWrite("post", "/report-definitions/:id/runs", RUN, (ctx) => {
    const report = scopeOf(ctx.viewer).reports.find((row) => row.id === ctx.id);
    const dataset = visibleDatasets(ctx.viewer).find((row) => row.code === report?.datasetCode);
    if (!report || !dataset) throw new ApiFailure("not_found");
    const { columns, rows } = runReport(report, dataset, biRows(ctx.viewer.tenantId, dataset.code));
    const row = ReportRunSchema.parse({
      id: newId("report-run"),
      tenantId: ctx.viewer.tenantId,
      reportId: report.id,
      requestedByStaffProfileId: ctx.staffId,
      status: "succeeded",
      format: "screen",
      rowCount: rows.length,
      fileId: null,
      errorCode: null,
      startedAt: ctx.now,
      finishedAt: ctx.now,
      createdAt: ctx.now,
    });
    return {
      row,
      body: ReportResultSchema.parse({
        run: row,
        columns,
        rows: rows.slice(0, REPORT_RESULT_ROWS),
      }),
      targetType: "reportRun",
      fields: ["reportId", "format", "rowCount"],
      status: 201,
      apply: () => {
        mockDb.reportRuns = [...mockDb.reportRuns, row];
      },
    };
  }),
];
