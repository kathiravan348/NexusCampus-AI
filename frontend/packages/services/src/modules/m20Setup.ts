import {
  AssessmentSchema,
  GradebookPaperSchema,
  GradingSchemeSchema,
  WeightsPreviewSchema,
  type AssessmentInput,
  type AssessmentStatus,
  type GradebookPaperInput,
  type GradingSchemeInput,
  type WeightsInput,
  type WeightsSaveInput,
} from "@nexus/contracts";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { z } from "zod";
import { queryKeys } from "../keys";
import { useServices } from "../query";
import { useSession } from "../session";

/* Grading schemes, assessments, their steps and weights (NEX-810): online only. */

const at = (path: string, id: string | null) =>
  id === null ? path : `${path}/${encodeURIComponent(id)}`;

/** A write in the gradebook setup; every M20 list is read again afterwards. */
function useSetupWrite<V, T>(
  request: (input: V) => { method: "POST" | "PUT"; path: string; body: unknown },
  schema: z.ZodType<T>,
) {
  const { client } = useServices();
  const { session } = useSession();
  const qc = useQueryClient();
  return useMutation<T, Error, V>({
    mutationFn: (input) => {
      const { method, path, body } = request(input);
      return client.send(method, path, body, schema);
    },
    onSuccess: async () => {
      if (!session) return;
      await qc.invalidateQueries({ queryKey: queryKeys.m20.gradingSchemes(session).slice(0, -1) });
    },
  });
}

/** Adds (`id: null`) or changes a grading scheme. */
export function useSaveGradingScheme() {
  return useSetupWrite(
    ({ id, input }: { id: string | null; input: GradingSchemeInput }) => ({
      method: id === null ? "POST" : "PUT",
      path: at("/grading-schemes", id),
      body: input,
    }),
    GradingSchemeSchema,
  );
}

/** Adds (`id: null`, a draft) or changes an assessment. */
export function useSaveAssessment() {
  return useSetupWrite(
    ({ id, input }: { id: string | null; input: AssessmentInput }) => ({
      method: id === null ? "POST" : "PUT",
      path: at("/assessments", id),
      body: input,
    }),
    AssessmentSchema,
  );
}

/** Takes an assessment one step forward or back. */
export function useMoveAssessment() {
  return useSetupWrite(
    ({ id, status }: { id: string; status: AssessmentStatus }) => ({
      method: "POST",
      path: `${at("/assessments", id)}/status`,
      body: { status },
    }),
    AssessmentSchema,
  );
}

/** What new weights do to the results. A mutation, so an old answer is never shown again. */
export function useWeightsPreview() {
  const { client } = useServices();
  return useMutation({
    mutationFn: ({ offeringId, input }: { offeringId: string; input: WeightsInput }) =>
      client.send(
        "POST",
        `${at("/subject-offerings", offeringId)}/weights/preview`,
        input,
        WeightsPreviewSchema,
      ),
    gcTime: 0,
  });
}

export function useSaveWeights() {
  return useSetupWrite(
    ({ offeringId, input }: { offeringId: string; input: WeightsSaveInput }) => ({
      method: "POST",
      path: `${at("/subject-offerings", offeringId)}/weights`,
      body: input,
    }),
    WeightsPreviewSchema,
  );
}

/** Fresh, authorised and audited each time; never cached on the device (NEX-811). */
export function useGradebookPaper() {
  const { client } = useServices();
  return useMutation({
    mutationFn: (input: GradebookPaperInput) =>
      client.send("POST", "/gradebook-papers", input, GradebookPaperSchema),
    gcTime: 0,
  });
}
