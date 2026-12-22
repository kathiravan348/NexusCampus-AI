import {
  EsgCarbonReportSchema,
  EsgEmissionFactorSchema,
  EsgReportDraftSuggestionSchema,
  EsgResourceRecordSchema,
  PAGE_SIZE_MAX,
  pageSchema,
  type EsgActivity,
  type EsgCarbonReport,
  type EsgCategory,
  type EsgReportDraftSuggestion,
} from "@nexus/contracts";
import { queryKeys } from "../keys";
import { NO_PERSIST, useScopedQuery } from "../query";

/** M81 sustainability (NEX-762): online only, so nothing here is kept on the device. */
const all = { pageSize: PAGE_SIZE_MAX };
const RecordPage = pageSchema(EsgResourceRecordSchema);
const FactorPage = pageSchema(EsgEmissionFactorSchema);
const ReportPage = pageSchema(EsgCarbonReportSchema);
const DraftPage = pageSchema(EsgReportDraftSuggestionSchema);

export function useEsgResourceRecords(filters: { readonly category?: EsgCategory } = {}) {
  return useScopedQuery(
    (s) => queryKeys.m81.records(s, filters),
    (c, signal) => c.get("/esg-resource-records", RecordPage, { ...all, ...filters }, { signal }),
    true,
    NO_PERSIST,
  );
}

export function useEsgEmissionFactors(filters: { readonly activity?: EsgActivity } = {}) {
  return useScopedQuery(
    (s) => queryKeys.m81.factors(s, filters),
    (c, signal) => c.get("/esg-emission-factors", FactorPage, { ...all, ...filters }, { signal }),
    true,
    NO_PERSIST,
  );
}

export function useEsgCarbonReports(filters: { readonly status?: EsgCarbonReport["status"] } = {}) {
  return useScopedQuery(
    (s) => queryKeys.m81.reports(s, filters),
    (c, signal) => c.get("/esg-carbon-reports", ReportPage, { ...all, ...filters }, { signal }),
    true,
    NO_PERSIST,
  );
}

export function useEsgReportDrafts(
  filters: {
    readonly reportId?: string;
    readonly decision?: EsgReportDraftSuggestion["decision"];
  } = {},
) {
  return useScopedQuery(
    (s) => queryKeys.m81.drafts(s, filters),
    (c, signal) => c.get("/esg-report-drafts", DraftPage, { ...all, ...filters }, { signal }),
    true,
    NO_PERSIST,
  );
}
