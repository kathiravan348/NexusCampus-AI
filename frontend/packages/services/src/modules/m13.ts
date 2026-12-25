import {
  EnrolmentSchema,
  LearnerCreatedSchema,
  LearnerDocumentSchema,
  LearnerMatchesSchema,
  LearnerSchema,
  PAGE_SIZE_MAX,
  pageSchema,
  type DuplicateCheckInput,
  type EnrolmentInput,
  type LearnerInput,
  type LearnerChange,
  type LearnerUpdate,
} from "@nexus/contracts";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { Parser } from "../client";
import { queryKeys } from "../keys";
import { collectPages } from "../pages";
import { useScopedQuery, useServices } from "../query";
import { useSession } from "../session";

const all = { pageSize: PAGE_SIZE_MAX };
const LearnerPage = pageSchema(LearnerSchema);
const EnrolmentPage = pageSchema(EnrolmentSchema);
const LearnerDocumentPage = pageSchema(LearnerDocumentSchema);

export function useLearners() {
  return useScopedQuery(queryKeys.m13.learners, (c, signal) =>
    collectPages((page) => c.get("/learners", LearnerPage, { ...all, page }, { signal })),
  );
}

export function useLearner(learnerId: string | null) {
  return useScopedQuery(
    (s) => queryKeys.m13.learner(s, learnerId),
    (c, signal) =>
      c.get(`/learners/${encodeURIComponent(learnerId ?? "")}`, LearnerSchema, undefined, {
        signal,
      }),
    learnerId !== null,
  );
}

export function useLearnerEnrolments(learnerId: string | null) {
  return useScopedQuery(
    (s) => queryKeys.m13.learnerEnrolments(s, learnerId),
    (c, signal) =>
      c.get(`/learners/${encodeURIComponent(learnerId ?? "")}/enrolments`, EnrolmentPage, all, {
        signal,
      }),
    learnerId !== null,
  );
}

export function useLearnerDocuments(learnerId: string | null) {
  return useScopedQuery(
    (s) => queryKeys.m13.learnerDocuments(s, learnerId),
    (c, signal) =>
      c.get(
        `/learners/${encodeURIComponent(learnerId ?? "")}/documents`,
        LearnerDocumentPage,
        all,
        { signal },
      ),
    learnerId !== null,
  );
}

const pathOf = (id: string) => `/learners/${encodeURIComponent(id)}`;

/** A learner write (NEX-793, online only); learners and the people behind them are read again. */
function useLearnerWrite<Input, Output>(
  request: (input: Input) => { method: "POST" | "PUT"; path: string; body: unknown },
  schema: Parser<Output>,
) {
  const { client } = useServices();
  const { session } = useSession();
  const qc = useQueryClient();
  return useMutation<Output, Error, Input>({
    mutationFn: (input) => {
      const { method, path, body } = request(input);
      return client.send(method, path, body, schema);
    },
    onSuccess: async () => {
      if (!session) return;
      await Promise.all([
        qc.invalidateQueries({ queryKey: queryKeys.m13.learners(session) }),
        qc.invalidateQueries({ queryKey: queryKeys.m02.people(session) }),
      ]);
    },
  });
}

export const useCreateLearner = () =>
  useLearnerWrite(
    (input: LearnerInput) => ({ method: "POST", path: "/learners", body: input }),
    LearnerCreatedSchema,
  );

export const useUpdateLearner = (id: string) =>
  useLearnerWrite(
    (input: LearnerUpdate) => ({ method: "PUT", path: pathOf(id), body: input }),
    LearnerSchema,
  );

export const useLearnerChange = (id: string) =>
  useLearnerWrite(
    (input: LearnerChange) => ({ method: "POST", path: pathOf(id) + "/changes", body: input }),
    LearnerSchema,
  );

export const useEnrolLearner = (id: string) =>
  useLearnerWrite(
    (input: EnrolmentInput) => ({ method: "POST", path: `${pathOf(id)}/enrolments`, body: input }),
    EnrolmentSchema,
  );

/** Learners who may be the same person. A `POST`, so that no name or date is in a URL. */
export function useDuplicateCheck() {
  const { client } = useServices();
  return useMutation({
    mutationFn: (input: DuplicateCheckInput) =>
      client.send("POST", "/learners/duplicate-check", input, LearnerMatchesSchema),
  });
}
