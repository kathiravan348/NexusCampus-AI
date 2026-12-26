import { useMutation } from "@tanstack/react-query";
import {
  DashboardSchema,
  FileLinkSchema,
  NlReportDraftSchema,
  ReportAnalysisSchema,
  ReportDefinitionSchema,
  ReportResultSchema,
  ReportRunSchema,
  ReportScheduleSchema,
  type DashboardEmbedInput,
  type DashboardInput,
  type ReportAnalysisInput,
  type ReportDraftDecisionInput,
  type ReportExportInput,
  type ReportInput,
  type ReportRowsInput,
  type ReportScheduleInput,
  type ReportScheduleStatusInput,
  type ReportSharingInput,
} from "@nexus/contracts";
import { queryKeys, type KeyScope } from "../keys";
import { NO_PERSIST, useServices } from "../query";
import { useOnlineWrite } from "./online-write";

/** M74 report writes (NEX-764, NEX-775, NEX-776–NEX-780; D262–D268): online only. Each list is refreshed for every filter. */
const drafts = (s: KeyScope) => queryKeys.m74.drafts(s, null).slice(0, -1);
const reports = (s: KeyScope) => queryKeys.m74.reports(s, null).slice(0, -1);
const dashboards = (s: KeyScope) => queryKeys.m74.dashboards(s);
const schedules = (s: KeyScope) => queryKeys.m74.schedules(s, null).slice(0, -1);
const runs = (s: KeyScope) => queryKeys.m74.runs(s, null).slice(0, -1);

export function useDecideReportDraft() {
  return useOnlineWrite(
    "POST",
    ({ id, input }: { readonly id: string; readonly input: ReportDraftDecisionInput }) => ({
      path: `/report-drafts/${encodeURIComponent(id)}/decision`,
      body: input,
    }),
    NlReportDraftSchema,
    [drafts, reports],
  );
}

export function useSetReportScheduleStatus() {
  return useOnlineWrite(
    "POST",
    ({ id, input }: { readonly id: string; readonly input: ReportScheduleStatusInput }) => ({
      path: `/report-schedules/${encodeURIComponent(id)}/status`,
      body: input,
    }),
    ReportScheduleSchema,
    [schedules],
  );
}

/** Runs a report with its dates put together, and beside the days before. The rows are only in the answer: they are kept in no list and never on the device. */
export function useAnalyseReport() {
  return useOnlineWrite(
    "POST",
    ({ id, input }: { readonly id: string; readonly input: ReportAnalysisInput }) => ({
      path: `/report-definitions/${encodeURIComponent(id)}/analysis`,
      body: input,
    }),
    ReportAnalysisSchema,
    [runs],
  );
}

/** Opens the rows behind one line of a report. Kept nowhere, like a run. */
export function useReportRows() {
  return useOnlineWrite(
    "POST",
    ({ id, input }: { readonly id: string; readonly input: ReportRowsInput }) => ({
      path: `/report-definitions/${encodeURIComponent(id)}/rows`,
      body: input,
    }),
    ReportResultSchema,
    [runs],
  );
}

export function usePrintReport() {
  return useOnlineWrite(
    "POST",
    (id: string) => ({ path: "/report-definitions/" + encodeURIComponent(id) + "/print" }),
    ReportResultSchema,
    [runs],
  );
}

export function useExportReport() {
  return useOnlineWrite(
    "POST",
    ({ id, input }: { readonly id: string; readonly input: ReportExportInput }) => ({
      path: `/report-definitions/${encodeURIComponent(id)}/exports`,
      body: input,
    }),
    ReportRunSchema,
    [runs],
  );
}

/** Asks for a short-lived link to the file of one's own export; never cached or saved (D126, D264). */
export function useReportFileLink() {
  const { client, scope } = useServices();
  return useMutation({
    networkMode: "always",
    retry: false,
    gcTime: 0,
    meta: NO_PERSIST,
    mutationFn: async (runId: string) => {
      if (!scope) throw new Error("Sign in before reading");
      return client.get(`/report-runs/${encodeURIComponent(runId)}/file`, FileLinkSchema);
    },
  });
}

export function useCreateReport() {
  return useOnlineWrite(
    "POST",
    (input: ReportInput) => ({ path: "/report-definitions", body: input }),
    ReportDefinitionSchema,
    [reports],
  );
}

export function useChangeReport() {
  return useOnlineWrite(
    "PATCH",
    ({ id, input }: { readonly id: string; readonly input: ReportInput }) => ({
      path: `/report-definitions/${encodeURIComponent(id)}`,
      body: input,
    }),
    ReportDefinitionSchema,
    [reports],
  );
}

export function useDeleteReport() {
  return useOnlineWrite(
    "DELETE",
    (id: string) => ({ path: `/report-definitions/${encodeURIComponent(id)}` }),
    ReportDefinitionSchema,
    [reports, runs],
  );
}

/** Shares one's own report with roles; no roles makes it private again. */
export function useShareReport() {
  return useOnlineWrite(
    "POST",
    ({ id, input }: { readonly id: string; readonly input: ReportSharingInput }) => ({
      path: `/report-definitions/${encodeURIComponent(id)}/sharing`,
      body: input,
    }),
    ReportDefinitionSchema,
    [reports],
  );
}

export function useCreateReportSchedule() {
  return useOnlineWrite(
    "POST",
    (input: ReportScheduleInput) => ({ path: "/report-schedules", body: input }),
    ReportScheduleSchema,
    [schedules],
  );
}

export function useChangeReportSchedule() {
  return useOnlineWrite(
    "PATCH",
    ({ id, input }: { readonly id: string; readonly input: ReportScheduleInput }) => ({
      path: `/report-schedules/${encodeURIComponent(id)}`,
      body: input,
    }),
    ReportScheduleSchema,
    [schedules],
  );
}

export function useDeleteReportSchedule() {
  return useOnlineWrite(
    "DELETE",
    (id: string) => ({ path: `/report-schedules/${encodeURIComponent(id)}` }),
    ReportScheduleSchema,
    [schedules],
  );
}

export function useCreateDashboard() {
  return useOnlineWrite(
    "POST",
    (input: DashboardInput) => ({ path: "/report-dashboards", body: input }),
    DashboardSchema,
    [dashboards],
  );
}

export function useChangeDashboard() {
  return useOnlineWrite(
    "PATCH",
    ({ id, input }: { readonly id: string; readonly input: DashboardInput }) => ({
      path: `/report-dashboards/${encodeURIComponent(id)}`,
      body: input,
    }),
    DashboardSchema,
    [dashboards],
  );
}

/** Shares one's own dashboard with roles; its reports are not shared with it. */
export function useShareDashboard() {
  return useOnlineWrite(
    "POST",
    ({ id, input }: { readonly id: string; readonly input: ReportSharingInput }) => ({
      path: `/report-dashboards/${encodeURIComponent(id)}/sharing`,
      body: input,
    }),
    DashboardSchema,
    [dashboards],
  );
}

/** The websites that may show one's own dashboard; none turns embedding off. */
export function useSetDashboardEmbed() {
  return useOnlineWrite(
    "POST",
    ({ id, input }: { readonly id: string; readonly input: DashboardEmbedInput }) => ({
      path: `/report-dashboards/${encodeURIComponent(id)}/embed`,
      body: input,
    }),
    DashboardSchema,
    [dashboards],
  );
}

export function useDeleteDashboard() {
  return useOnlineWrite(
    "DELETE",
    (id: string) => ({ path: `/report-dashboards/${encodeURIComponent(id)}` }),
    DashboardSchema,
    [dashboards],
  );
}
