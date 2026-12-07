import {
  AccreditationCriterionSchema,
  AccreditationEvidenceLinkSchema,
  AccreditationFrameworkSchema,
  AccreditationSelfStudyReportSchema,
  PAGE_SIZE_MAX,
  pageSchema,
} from "@nexus/contracts";
import { queryKeys } from "../keys";
import { useScopedQuery } from "../query";

const all = { pageSize: PAGE_SIZE_MAX };
const AccreditationFrameworkPage = pageSchema(AccreditationFrameworkSchema);
const AccreditationCriterionPage = pageSchema(AccreditationCriterionSchema);
const AccreditationEvidenceLinkPage = pageSchema(AccreditationEvidenceLinkSchema);
const AccreditationSelfStudyReportPage = pageSchema(AccreditationSelfStudyReportSchema);

export function useAccreditationFrameworks() {
  return useScopedQuery(
    (s) => queryKeys.m72.accreditationFrameworks(s),
    (c, signal) => c.get("/accreditation-frameworks", AccreditationFrameworkPage, all, { signal }),
  );
}

export function useAccreditationCriteria(frameworkId: string | null = null) {
  const query = frameworkId === null ? all : { ...all, frameworkId };
  return useScopedQuery(
    (s) => queryKeys.m72.accreditationCriteria(s, frameworkId),
    (c, signal) => c.get("/accreditation-criteria", AccreditationCriterionPage, query, { signal }),
  );
}

export function useAccreditationEvidenceLinks(criterionId: string | null = null) {
  const query = criterionId === null ? all : { ...all, criterionId };
  return useScopedQuery(
    (s) => queryKeys.m72.accreditationEvidenceLinks(s, criterionId),
    (c, signal) =>
      c.get("/accreditation-evidence-links", AccreditationEvidenceLinkPage, query, { signal }),
  );
}

export function useAccreditationSelfStudyReports(frameworkId: string | null = null) {
  const query = frameworkId === null ? all : { ...all, frameworkId };
  return useScopedQuery(
    (s) => queryKeys.m72.accreditationSelfStudyReports(s, frameworkId),
    (c, signal) =>
      c.get("/accreditation-self-study-reports", AccreditationSelfStudyReportPage, query, {
        signal,
      }),
  );
}
