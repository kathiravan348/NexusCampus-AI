import {
  EquipmentCalibrationSchema,
  LabRiskCheckSchema,
  LabSafetyLogEntrySchema,
  PAGE_SIZE_MAX,
  PracticalCompetencySchema,
  PracticalLogEntrySchema,
  PracticalProgressSchema,
  pageSchema,
  type PracticalLogEntry,
  type PracticalLogEntryInput,
  type PracticalRejectInput,
} from "@nexus/contracts";
import { useMutation, useQueryClient, type QueryKey } from "@tanstack/react-query";
import { queryKeys, type KeyScope } from "../keys";
import { idempotencyHeaders, useOutboxMutation } from "../mutation";
import { useScopedQuery, useServices } from "../query";

const all = { pageSize: PAGE_SIZE_MAX };
const LabSafetyLogEntryPage = pageSchema(LabSafetyLogEntrySchema);
const LabRiskCheckPage = pageSchema(LabRiskCheckSchema);
const EquipmentCalibrationPage = pageSchema(EquipmentCalibrationSchema);
const PracticalCompetencyPage = pageSchema(PracticalCompetencySchema);
const PracticalLogEntryPage = pageSchema(PracticalLogEntrySchema);
const PracticalProgressPage = pageSchema(PracticalProgressSchema);

export function useLabSafetyLogEntries() {
  return useScopedQuery(
    (s) => queryKeys.m89.labSafetyLogEntries(s),
    (c, signal) => c.get("/lab-safety-log-entries", LabSafetyLogEntryPage, all, { signal }),
  );
}

export function useLabRiskChecks(roomId: string | null = null) {
  const query = roomId === null ? all : { ...all, roomId };
  return useScopedQuery(
    (s) => queryKeys.m89.labRiskChecks(s, roomId),
    (c, signal) => c.get("/lab-risk-checks", LabRiskCheckPage, query, { signal }),
  );
}

export function useEquipmentCalibrations(assetId: string | null = null) {
  const query = assetId === null ? all : { ...all, assetId };
  return useScopedQuery(
    (s) => queryKeys.m89.equipmentCalibrations(s, assetId),
    (c, signal) => c.get("/equipment-calibrations", EquipmentCalibrationPage, query, { signal }),
  );
}

export function usePracticalCompetencies() {
  return useScopedQuery(
    (s) => queryKeys.m89.practicalCompetencies(s),
    (c, signal) => c.get("/practical-competencies", PracticalCompetencyPage, all, { signal }),
  );
}

export function usePracticalLogEntries(learnerId: string | null = null) {
  const query = learnerId === null ? all : { ...all, learnerId };
  return useScopedQuery(
    (s) => queryKeys.m89.practicalLogEntries(s, learnerId),
    (c, signal) => c.get("/practical-log-entries", PracticalLogEntryPage, query, { signal }),
  );
}

export function usePracticalProgress(learnerId: string | null = null) {
  const query = learnerId === null ? all : { ...all, learnerId };
  return useScopedQuery(
    (s) => queryKeys.m89.practicalProgress(s, learnerId),
    (c, signal) => c.get("/practical-progress", PracticalProgressPage, query, { signal }),
  );
}

const enc = encodeURIComponent;

const practicalWritePrefixes = (s: KeyScope): readonly QueryKey[] => [
  queryKeys.m89.practicalLogEntries(s, null).slice(0, -1),
  queryKeys.m89.practicalProgress(s, null).slice(0, -1),
];

/** Records a learner's practical log entry via the L2 outbox (M89, NEX-426). */
export function useRecordPracticalEntry() {
  const { scope } = useServices();
  const qc = useQueryClient();

  return useOutboxMutation<PracticalLogEntryInput, PracticalLogEntry>({
    moduleId: "M89",
    operation: "practical.record",
    mergeRule: "lww-audited",
    send: async (client, input, idempotencyKey) => {
      const entry = await client.send(
        "POST",
        "/practical-log-entries",
        input,
        PracticalLogEntrySchema,
        { headers: idempotencyHeaders(idempotencyKey) },
      );
      if (scope) {
        await Promise.all(
          practicalWritePrefixes(scope).map((queryKey) => qc.invalidateQueries({ queryKey })),
        );
      }
      return entry;
    },
  });
}

/** Signs off a practical log entry via the L2 outbox (M89, NEX-426). */
export function useSignOffPracticalEntry() {
  const { scope } = useServices();
  const qc = useQueryClient();

  return useOutboxMutation<{ entryId: string }, PracticalLogEntry>({
    moduleId: "M89",
    operation: "practical.signOff",
    mergeRule: "lww-audited",
    send: async (client, { entryId }, idempotencyKey) => {
      const entry = await client.send(
        "POST",
        `/practical-log-entries/${enc(entryId)}/sign-off`,
        undefined,
        PracticalLogEntrySchema,
        { headers: idempotencyHeaders(idempotencyKey) },
      );
      if (scope) {
        await Promise.all(
          practicalWritePrefixes(scope).map((queryKey) => qc.invalidateQueries({ queryKey })),
        );
      }
      return entry;
    },
  });
}

/** Rejects a practical log entry online only (L1, M89, NEX-426). */
export function useRejectPracticalEntry() {
  const { client, scope } = useServices();
  const qc = useQueryClient();

  return useMutation({
    networkMode: "always",
    retry: false,
    mutationFn: async ({
      entryId,
      input,
    }: {
      entryId: string;
      input: PracticalRejectInput;
    }): Promise<PracticalLogEntry> => {
      if (!scope) throw new Error("Sign in before writing");
      if (typeof navigator !== "undefined" && navigator.onLine === false) {
        throw new Error("Connect to save");
      }
      const entry = await client.send(
        "POST",
        `/practical-log-entries/${enc(entryId)}/reject`,
        input,
        PracticalLogEntrySchema,
        { headers: idempotencyHeaders(globalThis.crypto.randomUUID()) },
      );
      await Promise.all(
        practicalWritePrefixes(scope).map((queryKey) => qc.invalidateQueries({ queryKey })),
      );
      return entry;
    },
  });
}
