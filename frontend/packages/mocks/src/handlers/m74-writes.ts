import {
  canTotal,
  ReportAnalysisSchema,
  type ReportAnalysis,
  type ReportResult,
  FileLinkSchema,
  hasReportFile,
  NlReportDraftSchema,
  ReportDefinitionSchema,
  ReportDraftDecisionInputSchema,
  ReportExportInputSchema,
  ReportInputSchema,
  ReportResultSchema,
  ReportRunSchema,
  ReportScheduleSchema,
  ReportScheduleStatusInputSchema,
  REPORT_RESULT_ROWS,
} from "@nexus/contracts";
import { ApiFailure, ofTenant, type Viewer } from "../context";
import { mockDb } from "../db";
import { biRows } from "../fixtures/bi-rows";
import { found, get, ok } from "./route";
import { appendAudit, newId } from "./write";
import { scopeOf, visibleDatasets } from "./m74";
import {
  onlineWrite,
  ownRow,
  replaceRow,
  type OnlineWrite,
  type OnlineWriteResult,
} from "./online-write";
import { runReport } from "./report-engine";
import { nextRunAt } from "./schedule-time";

/** M74 writes (NEX-764, NEX-775, NEX-776, NEX-777; D262–D265): reports, AI drafts, schedules, runs, files. What a viewer may not see is 404 here too. */
const DRAFTS = { module: "M74", permission: "m74.reports.manage" } as const;
const SCHEDULES = { module: "M74", permission: "m74.schedules.manage" } as const;
const RUN = { module: "M74", permission: "m74.reports.run" } as const;
const EXPORT = { module: "M74", permission: "m74.reports.export" } as const;
const STORAGE_ORIGIN = "https://storage.invalid";
const LINK_TTL_MS = 5 * 60 * 1000;

/** Input for a report made only of data open to the viewer; which field is wrong is not said. */
function reportInputFor(viewer: Viewer) {
  const { mayQuery } = scopeOf(viewer);
  const datasets = visibleDatasets(viewer);
  return ReportInputSchema.refine(mayQuery, { path: ["columns"] }).refine(
    ({ datasetCode, aggregates }) => {
      const fields = datasets.find((row) => row.code === datasetCode)?.fields ?? [];
      return aggregates.every(({ field, fn }) =>
        fields.some((item) => item.key === field && canTotal(item.type, fn)),
      );
    },
    { path: ["aggregates"] },
  );
}

/** The viewer's own report. One they may open but do not own is 403; any other is 404. */
export function ownReport(viewer: Viewer, id: string) {
  const { reports, staffIds } = scopeOf(viewer);
  const report = found(reports.find((row) => row.id === id));
  if (!staffIds.has(report.ownerStaffProfileId)) throw new ApiFailure("forbidden");
  return report;
}

/** Runs a report the viewer may open now; anything else is 404, also a report of their own (D263). */
export function openReport(viewer: Viewer, id: string) {
  const report = found(scopeOf(viewer).reports.find((row) => row.id === id));
  const dataset = found(visibleDatasets(viewer).find((row) => row.code === report.datasetCode));
  return { report, dataset, source: biRows(viewer.tenantId, dataset.code) };
}

function openAndRun(viewer: Viewer, id: string) {
  const { report, dataset, source } = openReport(viewer, id);
  return { report, ...runReport(report, dataset, source) };
}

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
  onlineWrite("post", "/report-definitions/:id/runs", RUN, (ctx) => screenResult(ctx, false)),
  onlineWrite("post", "/report-definitions/:id/print", EXPORT, (ctx) => {
    if (!ctx.viewer.permissions.has("m74.reports.run")) throw new ApiFailure("forbidden");
    return screenResult(ctx, true);
  }),

  onlineWrite("post", "/report-definitions/:id/exports", EXPORT, (ctx) => {
    const { report, rows } = openAndRun(ctx.viewer, ctx.id);
    const { format } = ctx.input(ReportExportInputSchema);
    // The server queues this; the mock is done at once and makes no real file.
    const row = ReportRunSchema.parse({
      id: newId("report-run"),
      tenantId: ctx.viewer.tenantId,
      reportId: report.id,
      requestedByStaffProfileId: ctx.staffId,
      status: "succeeded",
      format,
      rowCount: rows.length,
      fileId: newId("fil"),
      errorCode: null,
      startedAt: ctx.now,
      finishedAt: ctx.now,
      createdAt: ctx.now,
    });
    return {
      row,
      targetType: "reportRun",
      fields: ["reportId", "format", "rowCount"],
      status: 201,
      apply: () => {
        mockDb.reportRuns = [...mockDb.reportRuns, row];
      },
    };
  }),
  get("/report-runs/:id/file", EXPORT, async ({ viewer, params }) => {
    const { staffIds, reportIds } = scopeOf(viewer);
    const run = found(
      ofTenant(mockDb.reportRuns, viewer.tenantId).find(
        (row) =>
          row.id === params["id"] &&
          staffIds.has(row.requestedByStaffProfileId) &&
          reportIds.has(row.reportId) &&
          hasReportFile(row, Date.now()),
      ),
    );
    await appendAudit(viewer, {
      module: EXPORT.module,
      action: EXPORT.permission,
      targetType: "reportFile",
      targetId: run.id,
      fields: ["opened"],
    });
    return ok(FileLinkSchema, {
      url: `${STORAGE_ORIGIN}/files/${globalThis.crypto.randomUUID()}`,
      expiresAt: new Date(Date.now() + LINK_TTL_MS).toISOString(),
    });
  }),
  onlineWrite("post", "/report-definitions", DRAFTS, (ctx) => {
    const row = ReportDefinitionSchema.parse({
      ...ctx.input(reportInputFor(ctx.viewer)),
      id: newId("report"),
      tenantId: ctx.viewer.tenantId,
      ownerStaffProfileId: ctx.staffId,
      visibility: "private",
      sharedRoleIds: [],
      createdAt: ctx.now,
      updatedAt: ctx.now,
    });
    return {
      row,
      targetType: "report",
      fields: Object.keys(row),
      status: 201,
      apply: () => {
        mockDb.reportDefinitions = [...mockDb.reportDefinitions, row];
      },
    };
  }),
  onlineWrite("patch", "/report-definitions/:id", DRAFTS, (ctx) => {
    const old = ownReport(ctx.viewer, ctx.id);
    const input = ctx.input(
      reportInputFor(ctx.viewer).refine((next) => next.datasetCode === old.datasetCode, {
        path: ["datasetCode"],
      }),
    );
    const row = ReportDefinitionSchema.parse({ ...old, ...input, updatedAt: ctx.now });
    return {
      row,
      targetType: "report",
      fields: [...Object.keys(input), "updatedAt"],
      apply: () => {
        mockDb.reportDefinitions = replaceRow(mockDb.reportDefinitions, row);
      },
    };
  }),
  onlineWrite("delete", "/report-definitions/:id", DRAFTS, (ctx) => {
    const row = ownReport(ctx.viewer, ctx.id);
    const { tenantId } = ctx.viewer;
    const used =
      ofTenant(mockDb.reportSchedules, tenantId).some((item) => item.reportId === row.id) ||
      ofTenant(mockDb.dashboards, tenantId).some((item) =>
        item.tiles.some((tile) => tile.reportId === row.id),
      );
    if (used) throw new ApiFailure("conflict");
    return {
      row,
      targetType: "report",
      fields: ["removed"],
      apply: () => {
        mockDb.reportDefinitions = mockDb.reportDefinitions.filter((old) => old.id !== row.id);
      },
    };
  }),
];
function screenResult(ctx: OnlineWrite, printing: boolean): OnlineWriteResult {
  const { report, ...result } = openAndRun(ctx.viewer, ctx.id);
  return shownResult(ctx, report.id, result, printing ? "reportPrint" : "reportRun", printing);
}

/** Records a run on screen and answers its first rows. */
export function shownResult(
  ctx: OnlineWrite,
  reportId: string,
  { columns, rows }: Pick<ReportResult, "columns" | "rows">,
  targetType: string,
  once: boolean,
  more?: Omit<ReportAnalysis, keyof ReportResult>,
): OnlineWriteResult {
  const row = ReportRunSchema.parse({
    id: newId("report-run"),
    tenantId: ctx.viewer.tenantId,
    reportId,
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
    body: (more ? ReportAnalysisSchema : ReportResultSchema).parse({
      ...more,
      run: row,
      columns,
      rows: rows.slice(0, REPORT_RESULT_ROWS),
    }),
    targetType,
    once,
    fields: ["reportId", "format", "rowCount"],
    status: 201,
    apply: () => {
      mockDb.reportRuns = [...mockDb.reportRuns, row];
    },
  };
}
