import {
  DashboardSchema,
  DatasetSchema,
  NlReportDraftSchema,
  PAGE_SIZE_MAX,
  ReportAudienceSchema,
  ReportDefinitionSchema,
  ReportRunSchema,
  ReportScheduleSchema,
  pageSchema,
  type NlReportDraft,
  type ReportRun,
} from "@nexus/contracts";
import { queryKeys } from "../keys";
import { NO_PERSIST, useScopedQuery } from "../query";

const all = { pageSize: PAGE_SIZE_MAX };
const DatasetPage = pageSchema(DatasetSchema);
const ReportPage = pageSchema(ReportDefinitionSchema);
const RunPage = pageSchema(ReportRunSchema);
const SchedulePage = pageSchema(ReportScheduleSchema);
const DashboardPage = pageSchema(DashboardSchema);
const DraftPage = pageSchema(NlReportDraftSchema);

/** Datasets the viewer may read in the source module (D239). */
export function useReportDatasets() {
  return useScopedQuery(
    (s) => queryKeys.m74.datasets(s),
    (c, signal) => c.get("/report-datasets", DatasetPage, all, { signal }),
  );
}

export function useReportDefinitions(filters: { readonly datasetCode?: string } = {}) {
  return useScopedQuery(
    (s) => queryKeys.m74.reports(s, filters),
    (c, signal) => c.get("/report-definitions", ReportPage, { ...all, ...filters }, { signal }),
  );
}

export function useReportDashboards() {
  return useScopedQuery(
    (s) => queryKeys.m74.dashboards(s),
    (c, signal) => c.get("/report-dashboards", DashboardPage, all, { signal }),
  );
}

/** The viewer's own runs; never kept on the device. */
export function useReportRuns(
  filters: { readonly reportId?: string; readonly status?: ReportRun["status"] } = {},
) {
  return useScopedQuery(
    (s) => queryKeys.m74.runs(s, filters),
    (c, signal) => c.get("/report-runs", RunPage, { ...all, ...filters }, { signal }),
    true,
    NO_PERSIST,
  );
}

export function useReportSchedules(filters: { readonly reportId?: string } = {}) {
  return useScopedQuery(
    (s) => queryKeys.m74.schedules(s, filters),
    (c, signal) => c.get("/report-schedules", SchedulePage, { ...all, ...filters }, { signal }),
    true,
    NO_PERSIST,
  );
}

export function useReportDrafts(filters: { readonly decision?: NlReportDraft["decision"] } = {}) {
  return useScopedQuery(
    (s) => queryKeys.m74.drafts(s, filters),
    (c, signal) => c.get("/report-drafts", DraftPage, { ...all, ...filters }, { signal }),
    true,
    NO_PERSIST,
  );
}

/** Names of the roles and staff a report can be shared with or sent to (D266); never kept on the device. */
export function useReportAudience(enabled = true) {
  return useScopedQuery(
    (s) => queryKeys.m74.audience(s),
    (c, signal) => c.get("/report-audience", ReportAudienceSchema, {}, { signal }),
    enabled,
    NO_PERSIST,
  );
}
