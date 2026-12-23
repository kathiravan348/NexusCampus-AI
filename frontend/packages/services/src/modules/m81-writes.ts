import {
  EsgCarbonReportSchema,
  EsgEmissionFactorSchema,
  EsgReportDraftSuggestionSchema,
  EsgResourceRecordSchema,
  type EsgFactorInput,
  type EsgRecordInput,
  type EsgReportDraftDecisionInput,
  type EsgReportInput,
  type EsgReportTextInput,
} from "@nexus/contracts";
import { queryKeys, type KeyScope } from "../keys";
import { useOnlineWrite } from "./online-write";

/** M81 usage, factor and carbon report changes (NEX-772, D278): online only; the server calculates every number. */
interface Change<T> {
  readonly id: string;
  readonly input: T;
}
const records = (s: KeyScope) => queryKeys.m81.records(s, null).slice(0, -1);
const factors = (s: KeyScope) => queryKeys.m81.factors(s, null).slice(0, -1);
const reports = (s: KeyScope) => queryKeys.m81.reports(s, null).slice(0, -1);
const drafts = (s: KeyScope) => queryKeys.m81.drafts(s, null).slice(0, -1);
const report = (id: string, step = "") => `/esg-carbon-reports/${encodeURIComponent(id)}${step}`;

export const useAddEsgRecord = () =>
  useOnlineWrite(
    "POST",
    (body: EsgRecordInput) => ({ path: "/esg-resource-records", body }),
    EsgResourceRecordSchema,
    [records],
  );

export const useRemoveEsgRecord = () =>
  useOnlineWrite(
    "DELETE",
    (id: string) => ({ path: `/esg-resource-records/${encodeURIComponent(id)}` }),
    EsgResourceRecordSchema,
    [records],
  );

export const useAddEsgFactor = () =>
  useOnlineWrite(
    "POST",
    (body: EsgFactorInput) => ({ path: "/esg-emission-factors", body }),
    EsgEmissionFactorSchema,
    [factors],
  );

export const useRemoveEsgFactor = () =>
  useOnlineWrite(
    "DELETE",
    (id: string) => ({ path: `/esg-emission-factors/${encodeURIComponent(id)}` }),
    EsgEmissionFactorSchema,
    [factors],
  );

export const useMakeEsgReport = () =>
  useOnlineWrite(
    "POST",
    (body: EsgReportInput) => ({ path: "/esg-carbon-reports", body }),
    EsgCarbonReportSchema,
    [reports],
  );

export const useWriteEsgReportText = () =>
  useOnlineWrite(
    "PATCH",
    ({ id, input }: Change<EsgReportTextInput>) => ({ path: report(id), body: input }),
    EsgCarbonReportSchema,
    [reports],
  );

export const useDeleteEsgReport = () =>
  useOnlineWrite("DELETE", (id: string) => ({ path: report(id) }), EsgCarbonReportSchema, [
    reports,
    drafts,
  ]);

export const useApproveEsgReport = () =>
  useOnlineWrite(
    "POST",
    (id: string) => ({ path: report(id, "/approve") }),
    EsgCarbonReportSchema,
    [reports],
  );

export const useWithdrawEsgReport = () =>
  useOnlineWrite(
    "POST",
    (id: string) => ({ path: report(id, "/withdraw") }),
    EsgCarbonReportSchema,
    [reports],
  );

/** Accepting puts the text into the draft report; it never approves the report. */
export const useDecideEsgReportDraft = () =>
  useOnlineWrite(
    "POST",
    ({ id, input }: Change<EsgReportDraftDecisionInput>) => ({
      path: `/esg-report-drafts/${encodeURIComponent(id)}/decision`,
      body: input,
    }),
    EsgReportDraftSuggestionSchema,
    [drafts, reports],
  );
