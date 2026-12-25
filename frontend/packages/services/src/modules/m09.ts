import {
  ColumnMappingSchema,
  ImportApplySchema,
  ImportComparisonSchema,
  type ImportApplyInput,
  ImportPreviewSchema,
  type ImportPreviewInput,
  ImportJobSchema,
  ImportRowIssueSchema,
  PAGE_SIZE_MAX,
  DecisionsChangedSchema,
  PromotionDecisionReadSchema,
  PromotionDecisionSchema,
  RolloverClassesSchema,
  RehearsalSchema,
  RunListSchema,
  RolloverRunSchema,
  pageSchema,
  type ImportJob,
  type ImportJobInput,
  type DecisionsChangeInput,
  type PromotionDecision,
  type PromotionDecisionInput,
  type RolloverRun,
  type RolloverRunInput,
  type RunListInput,
} from "@nexus/contracts";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { queryKeys } from "../keys";
import { useScopedQuery, useServices } from "../query";
import { useSession } from "../session";

const all = { pageSize: PAGE_SIZE_MAX };
const ImportJobPage = pageSchema(ImportJobSchema);
const ColumnMappingPage = pageSchema(ColumnMappingSchema);
const ImportRowIssuePage = pageSchema(ImportRowIssueSchema);
const RolloverRunPage = pageSchema(RolloverRunSchema);
const PromotionDecisionPage = pageSchema(PromotionDecisionReadSchema);

export function useImportJobs() {
  return useScopedQuery(queryKeys.m09.importJobs, (c, signal) =>
    c.get("/import-jobs", ImportJobPage, all, { signal }),
  );
}

export function useImportJobMappings(jobId: string | null) {
  return useScopedQuery(
    (s) => queryKeys.m09.importJobMappings(s, jobId),
    (c, signal) =>
      c.get(`/import-jobs/${encodeURIComponent(jobId ?? "")}/mappings`, ColumnMappingPage, all, {
        signal,
      }),
    jobId !== null,
  );
}

export function useImportJobIssues(jobId: string | null) {
  return useScopedQuery(
    (s) => queryKeys.m09.importJobIssues(s, jobId),
    (c, signal) =>
      c.get(`/import-jobs/${encodeURIComponent(jobId ?? "")}/issues`, ImportRowIssuePage, all, {
        signal,
      }),
    jobId !== null,
  );
}

/** Class sizes and open balances of one academic year, to compare with the old system (NEX-809). */
export function useImportComparison(academicYearId: string | null) {
  return useScopedQuery(
    (s) => queryKeys.m09.comparison(s, academicYearId),
    (c, signal) =>
      c.get(
        "/import-comparison",
        ImportComparisonSchema,
        { academicYearId: academicYearId ?? "" },
        { signal },
      ),
    academicYearId !== null,
  );
}

/** Registers an import job (M09, L0: online only) and invalidates M09 queries for the session. */
export function useCreateImportJob() {
  const { client } = useServices();
  const { session } = useSession();
  const qc = useQueryClient();
  return useMutation<ImportJob, Error, ImportJobInput>({
    mutationFn: (body) => client.send("POST", "/import-jobs", body, ImportJobSchema),
    onSuccess: async () => {
      if (!session) return;
      await qc.invalidateQueries({ queryKey: queryKeys.m09.importJobs(session).slice(0, -1) });
    },
  });
}

/** Do not put private files into the mutation cache. */
export function useImportPreview(job: string) {
  const { client } = useServices();
  const { session } = useSession();
  const qc = useQueryClient();
  return async (input: ImportPreviewInput) => {
    if (!navigator.onLine) throw new Error("Offline");
    const result = await client.send(
      "POST",
      "/import-jobs/" + encodeURIComponent(job) + "/preview",
      input,
      ImportPreviewSchema,
    );
    if (session && result.errorRows !== null)
      await qc.invalidateQueries({ queryKey: queryKeys.m09.importJobs(session).slice(0, -1) });
    return result;
  };
}
export function useImportApply(job: string) {
  const { client } = useServices();
  const qc = useQueryClient();
  return async (input: ImportApplyInput) => {
    if (!navigator.onLine) throw new Error("Offline");
    const result = await client.send(
      "POST",
      "/import-jobs/" + encodeURIComponent(job) + "/apply",
      input,
      ImportApplySchema,
    );
    if (input.accept) await qc.invalidateQueries();
    return result;
  };
}
export function useRolloverRuns() {
  return useScopedQuery(queryKeys.m86.rolloverRuns, (c, signal) =>
    c.get("/rollover-runs", RolloverRunPage, all, { signal }),
  );
}

export function useRolloverDecisions(runId: string | null, classGroupId = "") {
  return useScopedQuery(
    (s) => queryKeys.m86.rolloverDecisions(s, runId, classGroupId),
    (c, signal) =>
      c.get(
        `/rollover-runs/${encodeURIComponent(runId ?? "")}/decisions`,
        PromotionDecisionPage,
        classGroupId ? { ...all, classGroupId } : all,
        { signal },
      ),
    runId !== null,
  );
}

/** A run by class, the places of the next year and what changed since the dry run (NEX-815). */
export function useRolloverClasses(runId: string | null) {
  return useScopedQuery(
    (s) => queryKeys.m86.rolloverClasses(s, runId),
    (c, signal) =>
      c.get(
        `/rollover-runs/${encodeURIComponent(runId ?? "")}/classes`,
        RolloverClassesSchema,
        undefined,
        { signal },
      ),
    runId !== null,
  );
}

/** What is not ready for the next year; only a dry run is rehearsed (NEX-816). */
export function useRehearsal(runId: string | null) {
  return useScopedQuery(
    (s) => queryKeys.m86.rehearsal(s, runId),
    (c, signal) =>
      c.get(
        `/rollover-runs/${encodeURIComponent(runId ?? "")}/rehearsal`,
        RehearsalSchema,
        undefined,
        { signal },
      ),
    runId !== null,
  );
}

/** The names of a printed list are not kept (NEX-816). */
export function useRunListPrint(runId: string) {
  const { client } = useServices();
  return useMutation({
    mutationFn: (input: RunListInput) =>
      client.send(
        "POST",
        `/rollover-runs/${encodeURIComponent(runId)}/prints`,
        input,
        RunListSchema,
      ),
    gcTime: 0,
  });
}

/** Invalidates every M86 query of the session (runs and every run's decisions). */
function useInvalidateRollover() {
  const { session } = useSession();
  const qc = useQueryClient();
  return async () => {
    if (!session) return;
    await qc.invalidateQueries({ queryKey: queryKeys.m86.rolloverRuns(session).slice(0, -1) });
  };
}

/** Starts a rollover run with its dry run (M86, D84; L0: online only). */
export function useStartRollover() {
  const { client } = useServices();
  const invalidate = useInvalidateRollover();
  return useMutation<RolloverRun, Error, RolloverRunInput>({
    mutationFn: (body) => client.send("POST", "/rollover-runs", body, RolloverRunSchema),
    onSuccess: invalidate,
  });
}

/** Changes one learner's decision while the dry run is ready (M86, D84). */
export function useChangeDecision(runId: string) {
  const { client } = useServices();
  const invalidate = useInvalidateRollover();
  return useMutation<
    PromotionDecision,
    Error,
    { decisionId: string; input: PromotionDecisionInput }
  >({
    mutationFn: ({ decisionId, input }) =>
      client.send(
        "PUT",
        `/rollover-runs/${encodeURIComponent(runId)}/decisions/${encodeURIComponent(decisionId)}`,
        input,
        PromotionDecisionSchema,
      ),
    onSuccess: invalidate,
  });
}

/** Changes many learners of a dry run together: all or none (NEX-815). */
export function useChangeDecisions(runId: string) {
  const { client } = useServices();
  const invalidate = useInvalidateRollover();
  return useMutation<{ changed: number }, Error, DecisionsChangeInput>({
    mutationFn: (body) =>
      client.send(
        "POST",
        `/rollover-runs/${encodeURIComponent(runId)}/decisions/change`,
        body,
        DecisionsChangedSchema,
      ),
    onSuccess: invalidate,
  });
}

export type RolloverStep = "refresh" | "discard" | "confirm" | "rollback";

/** Updates, discards, applies or reverses a run (M86; D84, D324). A refused step loads the run again. */
export function useRolloverStep() {
  const { client } = useServices();
  const invalidate = useInvalidateRollover();
  return useMutation<RolloverRun, Error, { runId: string; step: RolloverStep }>({
    mutationFn: ({ runId, step }) =>
      client.send(
        "POST",
        `/rollover-runs/${encodeURIComponent(runId)}/${step}`,
        {},
        RolloverRunSchema,
      ),
    onSettled: invalidate,
  });
}
