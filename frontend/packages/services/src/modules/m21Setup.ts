import {
  ExamCheckSchema,
  ExamPaperSchema,
  ExamPrintSchema,
  ExamSchema,
  HallTicketSchema,
  TicketsIssuedSchema,
  type ExamInput,
  type ExamPaperInput,
  type ExamPrintInput,
  type ExamStatus,
} from "@nexus/contracts";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { z } from "zod";
import { queryKeys } from "../keys";
import { useScopedQuery, useServices } from "../query";
import { useSession } from "../session";

/* Exam setup, final check, hall tickets and prints (NEX-812): online only. */

const at = (path: string, id: string, tail = "") => `${path}/${encodeURIComponent(id)}${tail}`;

/** A write in the exam setup; every M21 list and check is read again afterwards. */
function useExamWrite<V, T>(
  request: (input: V) => { method: "POST" | "PUT" | "DELETE"; path: string; body: unknown },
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
      await qc.invalidateQueries({ queryKey: queryKeys.m21.exams(session).slice(0, -1) });
    },
  });
}

/** What still stops the exam from being final; asked again on each visit. */
export function useExamCheck(examId: string | null) {
  return useScopedQuery(
    (s) => queryKeys.m21.examCheck(s, examId),
    (c, signal) => c.get(at("/exams", examId ?? "", "/check"), ExamCheckSchema, {}, { signal }),
    examId !== null,
  );
}

/** Adds (`id: null`, planned) or changes an exam. */
export function useSaveExam() {
  return useExamWrite(
    ({ id, input }: { id: string | null; input: ExamInput }) => ({
      method: id === null ? "POST" : "PUT",
      path: id === null ? "/exams" : at("/exams", id),
      body: input,
    }),
    ExamSchema,
  );
}

export function useMoveExam() {
  return useExamWrite(
    ({ id, status }: { id: string; status: ExamStatus }) => ({
      method: "POST",
      path: at("/exams", id, "/status"),
      body: { status },
    }),
    ExamSchema,
  );
}

/** Adds (`id: null`) or changes a paper of a planned exam; a changed paper loses its seats. */
export function useSaveExamPaper() {
  return useExamWrite(
    ({ id, examId, input }: { id: string | null; examId: string; input: ExamPaperInput }) => ({
      method: id === null ? "POST" : "PUT",
      path: id === null ? at("/exams", examId, "/papers") : at("/exam-papers", id),
      body: input,
    }),
    ExamPaperSchema,
  );
}

export function useRemoveExamPaper() {
  return useExamWrite(
    (id: string) => ({ method: "DELETE", path: at("/exam-papers", id), body: {} }),
    ExamPaperSchema,
  );
}

/** One ticket for each learner who has none yet. */
export function useIssueHallTickets() {
  return useExamWrite(
    (examId: string) => ({ method: "POST", path: at("/exams", examId, "/hall-tickets"), body: {} }),
    TicketsIssuedSchema,
  );
}

export function useRevokeHallTicket() {
  return useExamWrite(
    ({ id, revoked }: { id: string; revoked: boolean }) => ({
      method: "PUT",
      path: at("/hall-tickets", id),
      body: { revoked },
    }),
    HallTicketSchema,
  );
}

/** Fresh, authorised and audited each time; never cached on the device. */
export function useExamPrint() {
  const { client } = useServices();
  return useMutation({
    mutationFn: (input: ExamPrintInput) =>
      client.send("POST", "/exam-prints", input, ExamPrintSchema),
    gcTime: 0,
  });
}
