import {
  comparedDays,
  moveDay,
  periodEnd,
  ReportAnalysisInputSchema,
  reportLimits,
  ReportRowsInputSchema,
  REPORT_RESULT_ROWS,
} from "@nexus/contracts";
import { ApiFailure, tenantDate } from "../context";

import { openReport, shownResult } from "./m74-writes";
import { onlineWrite } from "./online-write";
import { rowsBehind, runReport } from "./report-engine";

/** Looking at a report (NEX-859): dates put together, the days before, and the rows behind one line. */
const RUN = { module: "M74", permission: "m74.reports.run" } as const;
const wrong = (path: string) => new ApiFailure("invalid_request", [{ path, message: "Invalid" }]);

export const m74AnalysisHandlers = [
  onlineWrite("post", "/report-definitions/:id/analysis", RUN, (ctx) => {
    const { report, dataset, source } = openReport(ctx.viewer, ctx.id);
    const { by, compare } = ctx.input(ReportAnalysisInputSchema);
    if (by !== "day" && !report.groupBy.includes("date")) throw wrong("by");
    const { first, last } = reportLimits(report);
    const days = comparedDays(report);
    if (compare && days === null) throw wrong("compare");
    const result = runReport(report, dataset, source, { by });
    let previous = null;
    if (compare && days !== null && first !== null && last !== null) {
      const { rows } = runReport(report, dataset, source, { by, shift: days });
      previous = {
        firstDay: moveDay(first, -days),
        lastDay: moveDay(last, -days),
        rowCount: rows.length,
        rows: rows.slice(0, REPORT_RESULT_ROWS),
      };
    }
    const today = tenantDate(ctx.viewer.tenantId, ctx.now);
    const at = report.groupBy.indexOf("date");
    const shown = result.rows.slice(0, REPORT_RESULT_ROWS).map((row) => row[at]);
    const starts = at < 0 ? [] : [...new Set(shown.filter((day) => typeof day === "string"))];
    const incomplete = starts.sort().filter((start) => {
      const end = periodEnd(start, by);
      return end >= today || (first !== null && first > start) || (last !== null && last < end);
    });
    const dated = dataset.fields.some(({ key }) => key === "date");
    const unfinished = dated && (last === null || last >= today);
    const more = { by, incomplete, unfinished, previous };
    return shownResult(ctx, report.id, result, "reportRun", true, more);
  }),
  onlineWrite("post", "/report-definitions/:id/rows", RUN, (ctx) => {
    const { report, dataset, source } = openReport(ctx.viewer, ctx.id);
    const { by, keys } = ctx.input(ReportRowsInputSchema);
    if (by !== "day" && !report.groupBy.includes("date")) throw wrong("by");
    const line = new Map(keys.map(({ field, value }) => [field, value]));
    const found = line.size === keys.length ? rowsBehind(report, dataset, source, line, by) : null;
    if (found === null) throw wrong("keys");
    return shownResult(ctx, report.id, found, "reportRows", true);
  }),
];
