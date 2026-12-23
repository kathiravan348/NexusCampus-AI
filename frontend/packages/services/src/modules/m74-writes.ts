import {
  NlReportDraftSchema,
  ReportResultSchema,
  ReportScheduleSchema,
  type ReportDraftDecisionInput,
  type ReportScheduleStatusInput,
} from "@nexus/contracts";
import { queryKeys, type KeyScope } from "../keys";
import { useOnlineWrite } from "./online-write";

/** M74 report writes (NEX-764, NEX-775; D262, D263): online only. Each list is refreshed for every filter. */
const drafts = (s: KeyScope) => queryKeys.m74.drafts(s, null).slice(0, -1);
const reports = (s: KeyScope) => queryKeys.m74.reports(s, null).slice(0, -1);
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

/** Runs a report on screen. The rows are only in the answer: they are kept in no list and never on the device. */
export function useRunReport() {
  return useOnlineWrite(
    "POST",
    (id: string) => ({ path: `/report-definitions/${encodeURIComponent(id)}/runs` }),
    ReportResultSchema,
    [runs],
  );
}
