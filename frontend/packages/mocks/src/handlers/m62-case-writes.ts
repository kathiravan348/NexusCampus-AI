import {
  BehaviourIncidentEscalateInputSchema,
  SafeguardingCaseSchema,
  SafeguardingCaseInputSchema,
  SafeguardingCaseUpdateInputSchema,
  SafeguardingChronologyEntrySchema,
  SafeguardingChronologyInputSchema,
  RiskSignalSchema,
  RiskDecisionInputSchema,
  RiskSignalSettingSchema,
  RiskSignalSettingInputSchema,
} from "@nexus/contracts";
import { ApiFailure, tenantDate } from "../context";
import { mockDb } from "../db";
import { checkPiaFile, m62FileHandlers } from "./m62-files";
import { learnersWithin } from "./m61Places";
import { found, get, ok } from "./route";
import { appendAudit } from "./write";
import {
  SAFEGUARDING,
  checkLearnerAt,
  reachableRow,
  writeM62,
  wellbeingInput,
  wellbeingId,
  ownWellbeingRow,
  invalidWellbeingInput,
  type WellbeingWriteContext,
} from "./m62-writes";

export function riskSetting(tenantId: string) {
  return (
    mockDb.riskSignalSettings.find((row) => row.tenantId === tenantId) ??
    RiskSignalSettingSchema.parse({
      tenantId,
      enabled: mockDb.riskSignals.some((row) => row.tenantId === tenantId),
      piaFileId: null,
      changedByStaffProfileId: null,
      changedAt: null,
    })
  );
}

function openCase(ctx: WellbeingWriteContext) {
  const input = wellbeingInput(SafeguardingCaseInputSchema, ctx.raw);
  checkLearnerAt(ctx, SAFEGUARDING, input.learnerId);
  const now = ctx.now.toISOString();
  const row = wellbeingInput(SafeguardingCaseSchema, {
    ...input,
    id: wellbeingId("case"),
    tenantId: ctx.tenantId,
    leadStaffProfileId: ctx.staffProfileId,
    status: "open",
    openedAt: now,
    closedAt: null,
    createdAt: now,
    updatedAt: now,
  });
  return {
    status: 201,
    row,
    targetType: "safeguardingCase",
    fields: Object.keys(row),
    apply: () => mockDb.safeguardingCases.push(row),
  } as const;
}

function escalate(ctx: WellbeingWriteContext, id: string | undefined) {
  const incident = found(ownWellbeingRow(mockDb.behaviourIncidents, ctx, id));
  const reach = learnersWithin(ctx.viewer, SAFEGUARDING);
  if (!incident.learnerIds.some((learner) => reach.has(learner))) throw new ApiFailure("not_found");
  if (incident.escalatedCaseId !== null) throw new ApiFailure("conflict");
  const input = wellbeingInput(BehaviourIncidentEscalateInputSchema, ctx.raw);
  if (!incident.learnerIds.includes(input.learnerId)) throw invalidWellbeingInput("learnerId");
  const opened = openCase(ctx);
  return {
    ...opened,
    apply: () => {
      opened.apply();
      incident.escalatedCaseId = opened.row.id;
      incident.updatedAt = ctx.now.toISOString();
    },
  } as const;
}

function updateCase(ctx: WellbeingWriteContext, id: string | undefined) {
  const previous = reachableRow(mockDb.safeguardingCases, ctx, SAFEGUARDING, id);
  if (previous.status === "closed") throw new ApiFailure("conflict");
  const input = wellbeingInput(SafeguardingCaseUpdateInputSchema, ctx.raw);
  if (input.leadStaffProfileId !== undefined) {
    const staff = ownWellbeingRow(mockDb.roleProfiles, ctx, input.leadStaffProfileId);
    const today = tenantDate(ctx.tenantId, ctx.now);
    if (
      staff?.kind !== "staff" ||
      staff.status !== "active" ||
      staff.effectiveFrom > today ||
      (staff.effectiveTo !== null && staff.effectiveTo < today)
    )
      throw invalidWellbeingInput("leadStaffProfileId");
  }
  const now = ctx.now.toISOString();
  const row = wellbeingInput(SafeguardingCaseSchema, {
    ...previous,
    ...input,
    closedAt: input.status === "closed" ? now : null,
    updatedAt: now,
  });
  return {
    status: 200,
    row,
    targetType: "safeguardingCase",
    fields: [
      ...Object.keys(input),
      "updatedAt",
      ...(input.status === "closed" ? ["closedAt"] : []),
    ],
    apply: () => {
      mockDb.safeguardingCases[mockDb.safeguardingCases.indexOf(previous)] = row;
    },
  } as const;
}

function chronology(ctx: WellbeingWriteContext, id: string | undefined) {
  const previous = reachableRow(mockDb.safeguardingCases, ctx, SAFEGUARDING, id);
  if (previous.status === "closed") throw new ApiFailure("conflict");
  const input = wellbeingInput(SafeguardingChronologyInputSchema, ctx.raw);
  if (Date.parse(input.at) > ctx.now.getTime() + 300_000) throw invalidWellbeingInput("at");
  const row = wellbeingInput(SafeguardingChronologyEntrySchema, {
    ...input,
    id: wellbeingId("chronology"),
    tenantId: ctx.tenantId,
    caseId: previous.id,
    authorStaffProfileId: ctx.staffProfileId,
  });
  return {
    status: 201,
    row,
    targetType: "safeguardingChronology",
    fields: Object.keys(row),
    apply: () => mockDb.safeguardingChronology.push(row),
  } as const;
}

function decide(ctx: WellbeingWriteContext, id: string | undefined) {
  if (!riskSetting(ctx.tenantId).enabled) throw new ApiFailure("not_found");
  const previous = reachableRow(mockDb.riskSignals, ctx, SAFEGUARDING, id);
  if (previous.decision !== "pending") throw new ApiFailure("conflict");
  const input = wellbeingInput(RiskDecisionInputSchema, ctx.raw);
  const row = wellbeingInput(RiskSignalSchema, {
    ...previous,
    ...input,
    decidedByStaffProfileId: ctx.staffProfileId,
    decidedAt: ctx.now.toISOString(),
  });
  return {
    status: 200,
    row,
    targetType: "riskSignal",
    fields: ["decision", "decidedByStaffProfileId", "decidedAt"],
    apply: () => {
      mockDb.riskSignals[mockDb.riskSignals.indexOf(previous)] = row;
    },
  } as const;
}

function setting(ctx: WellbeingWriteContext) {
  const input = wellbeingInput(RiskSignalSettingInputSchema, ctx.raw);
  if (input.enabled || input.piaFileId !== riskSetting(ctx.tenantId).piaFileId)
    checkPiaFile(ctx.tenantId, input.piaFileId);
  const row = wellbeingInput(RiskSignalSettingSchema, {
    ...input,
    tenantId: ctx.tenantId,
    changedByStaffProfileId: ctx.staffProfileId,
    changedAt: ctx.now.toISOString(),
  });
  return {
    status: 200,
    row,
    targetType: "riskSignalSetting",
    fields: Object.keys(row),
    apply: () => {
      const index = mockDb.riskSignalSettings.findIndex((item) => item.tenantId === ctx.tenantId);
      if (index === -1) mockDb.riskSignalSettings.push(row);
      else mockDb.riskSignalSettings[index] = row;
    },
  } as const;
}

export const m62CaseWriteHandlers = [
  ...m62FileHandlers,
  writeM62("post", "/behaviour-incidents/:id/escalate", [SAFEGUARDING], "required", escalate),
  writeM62("post", "/safeguarding-cases", [SAFEGUARDING], "required", openCase),
  writeM62("patch", "/safeguarding-cases/:id", [SAFEGUARDING], "required", updateCase),
  writeM62("post", "/safeguarding-cases/:id/chronology", [SAFEGUARDING], "required", chronology),
  writeM62("post", "/risk-signals/:id/decide", [SAFEGUARDING], "required", decide),
  writeM62("put", "/risk-signal-setting", [SAFEGUARDING], "required", setting),
  get("/risk-signal-setting", { module: "M62", permission: SAFEGUARDING }, async (ctx) => {
    const row = riskSetting(ctx.viewer.tenantId);
    await appendAudit(ctx.viewer, {
      module: "M62",
      action: "m62.wellbeing.read",
      targetType: "riskSignalSetting",
      targetId: row.tenantId,
      fields: [],
    });
    return ok(RiskSignalSettingSchema, row);
  }),
];
