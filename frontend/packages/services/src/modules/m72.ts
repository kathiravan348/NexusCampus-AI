import {
  AccreditationCriterionSchema,
  AccreditationEvidenceLinkSchema,
  AccreditationFrameworkSchema,
  AccreditationSelfStudyReportSchema,
  PAGE_SIZE_MAX,
  pageSchema,
  type AccreditationEvidenceLink,
  type AccreditationEvidenceLinkInput,
  type AccreditationEvidenceReviewInput,
  type AccreditationSectionInput,
  type AccreditationSectionReviewInput,
  type AccreditationSelfStudyReport,
  type AccreditationSelfStudyStatusInput,
} from "@nexus/contracts";
import { useMutation, useQueryClient, type QueryKey } from "@tanstack/react-query";
import { ApiRequestError, type Parser } from "../client";
import { queryKeys, type KeyScope } from "../keys";
import { idempotencyHeaders } from "../mutation";
import { NO_PERSIST, useScopedQuery, useServices } from "../query";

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
    true,
    NO_PERSIST,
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
    true,
    NO_PERSIST,
  );
}

const evidenceKey = (scope: KeyScope) =>
  queryKeys.m72.accreditationEvidenceLinks(scope, null).slice(0, -1);
const reportKey = (scope: KeyScope) =>
  queryKeys.m72.accreditationSelfStudyReports(scope, null).slice(0, -1);
const evidencePath = "/accreditation-evidence-links";
const reportPath = "/accreditation-self-study-reports";

/** Accreditation writes are online only. They never enter the L2 queue. */
function useAccreditationWrite<Input, Result>(
  request: (input: Input) => { path: string; body: unknown },
  schema: Parser<Result>,
  key: (scope: KeyScope) => QueryKey,
) {
  const { client, scope } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    networkMode: "always",
    retry: false,
    mutationFn: async (input: Input) => {
      if (!scope) throw new Error("Sign in before writing");
      if (typeof navigator !== "undefined" && navigator.onLine === false) {
        throw new Error("Connect to save");
      }
      const { path, body } = request(input);
      try {
        const result = await client.send("POST", path, body, schema, {
          headers: idempotencyHeaders(globalThis.crypto.randomUUID()),
        });
        await queryClient.invalidateQueries({ queryKey: key(scope) });
        return result;
      } catch (error) {
        if (error instanceof ApiRequestError && error.offline) throw new Error("Connect to save");
        throw error;
      }
    },
  });
}

export function useLinkAccreditationEvidence() {
  return useAccreditationWrite<AccreditationEvidenceLinkInput, AccreditationEvidenceLink>(
    (body) => ({ path: evidencePath, body }),
    AccreditationEvidenceLinkSchema,
    evidenceKey,
  );
}

export function useReviewAccreditationEvidence() {
  return useAccreditationWrite<
    { evidenceId: string; input: AccreditationEvidenceReviewInput },
    AccreditationEvidenceLink
  >(
    ({ evidenceId, input: body }) => ({
      path: `${evidencePath}/${encodeURIComponent(evidenceId)}/review`,
      body,
    }),
    AccreditationEvidenceLinkSchema,
    evidenceKey,
  );
}

export function useSaveSelfStudySection() {
  return useAccreditationWrite<
    { reportId: string; input: AccreditationSectionInput },
    AccreditationSelfStudyReport
  >(
    ({ reportId, input: body }) => ({
      path: `${reportPath}/${encodeURIComponent(reportId)}/sections`,
      body,
    }),
    AccreditationSelfStudyReportSchema,
    reportKey,
  );
}

export function useReviewSelfStudySection() {
  return useAccreditationWrite<
    { reportId: string; input: AccreditationSectionReviewInput },
    AccreditationSelfStudyReport
  >(
    ({ reportId, input: body }) => ({
      path: `${reportPath}/${encodeURIComponent(reportId)}/sections/review`,
      body,
    }),
    AccreditationSelfStudyReportSchema,
    reportKey,
  );
}

export function useSetSelfStudyStatus() {
  return useAccreditationWrite<
    { reportId: string; input: AccreditationSelfStudyStatusInput },
    AccreditationSelfStudyReport
  >(
    ({ reportId, input: body }) => ({
      path: `${reportPath}/${encodeURIComponent(reportId)}/status`,
      body,
    }),
    AccreditationSelfStudyReportSchema,
    reportKey,
  );
}
