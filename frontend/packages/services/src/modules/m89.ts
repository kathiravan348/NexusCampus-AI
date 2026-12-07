import {
  EquipmentCalibrationSchema,
  LabRiskCheckSchema,
  LabSafetyLogEntrySchema,
  PAGE_SIZE_MAX,
  PracticalCompetencySchema,
  PracticalLogEntrySchema,
  PracticalProgressSchema,
  pageSchema,
} from "@nexus/contracts";
import { queryKeys } from "../keys";
import { useScopedQuery } from "../query";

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
