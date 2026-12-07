import {
  EquipmentCalibrationSchema,
  LabRiskCheckSchema,
  LabSafetyLogEntrySchema,
  PracticalCompetencySchema,
  PracticalLogEntrySchema,
  PracticalProgressSchema,
  pageSchema,
} from "@nexus/contracts";
import { ApiFailure, ofTenant } from "../context";
import { mockDb } from "../db";
import { get, list, param } from "./route";

const READ = { module: "M89", permission: "m89.lab.read" } as const;
const SIGNOFF = {
  module: "M89",
  permission: ["m89.signoff.record", "m89.lab.manage"],
} as const;

function tenantFilter(
  rows: readonly { readonly id: string; readonly tenantId: string }[],
  tenantId: string,
  url: URL,
  key: string,
): string | null {
  const id = param(url, key);
  if (id !== null && !ofTenant(rows, tenantId).some((row) => row.id === id)) {
    throw new ApiFailure("not_found");
  }
  return id;
}

export const m89Handlers = [
  get("/lab-safety-log-entries", READ, (ctx) =>
    list(
      ctx,
      ofTenant(mockDb.labSafetyLogEntries, ctx.viewer.tenantId),
      pageSchema(LabSafetyLogEntrySchema),
    ),
  ),
  get("/lab-risk-checks", READ, (ctx) => {
    const tenantId = ctx.viewer.tenantId;
    const roomId = tenantFilter(mockDb.rooms, tenantId, ctx.url, "roomId");
    const rows = ofTenant(mockDb.labRiskChecks, tenantId).filter(
      (row) => roomId === null || row.roomId === roomId,
    );
    return list(ctx, rows, pageSchema(LabRiskCheckSchema));
  }),
  get("/equipment-calibrations", READ, (ctx) => {
    const tenantId = ctx.viewer.tenantId;
    const assetId = tenantFilter(mockDb.assets, tenantId, ctx.url, "assetId");
    const rows = ofTenant(mockDb.equipmentCalibrations, tenantId).filter(
      (row) => assetId === null || row.assetId === assetId,
    );
    return list(ctx, rows, pageSchema(EquipmentCalibrationSchema));
  }),
  get("/practical-competencies", READ, (ctx) =>
    list(
      ctx,
      ofTenant(mockDb.practicalCompetencies, ctx.viewer.tenantId),
      pageSchema(PracticalCompetencySchema),
    ),
  ),
  get("/practical-log-entries", SIGNOFF, (ctx) => {
    const tenantId = ctx.viewer.tenantId;
    const learnerId = tenantFilter(mockDb.learners, tenantId, ctx.url, "learnerId");
    const rows = ofTenant(mockDb.practicalLogEntries, tenantId).filter(
      (row) => learnerId === null || row.learnerId === learnerId,
    );
    return list(ctx, rows, pageSchema(PracticalLogEntrySchema));
  }),
  get("/practical-progress", SIGNOFF, (ctx) => {
    const tenantId = ctx.viewer.tenantId;
    const tenantCompetencyIds = new Set(
      ofTenant(mockDb.practicalCompetencies, tenantId).map((item) => item.id),
    );
    const tenantLearnerIds = new Set(ofTenant(mockDb.learners, tenantId).map((item) => item.id));
    const learnerId = tenantFilter(mockDb.learners, tenantId, ctx.url, "learnerId");
    const rows = mockDb.practicalProgress.filter(
      (row) =>
        tenantCompetencyIds.has(row.competencyId) &&
        tenantLearnerIds.has(row.learnerId) &&
        (learnerId === null || row.learnerId === learnerId),
    );
    return list(ctx, rows, pageSchema(PracticalProgressSchema));
  }),
];
