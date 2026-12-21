import { z } from "zod";
import {
  FileIdSchema,
  HealthFileSchema,
  HealthFileUploadRequestSchema,
  HealthFileUploadSchema,
} from "./health";
import { IdSchema, IsoDateSchema, UtcDateTimeSchema } from "./common";

/**
 * M62 wellbeing, behaviour & safeguarding contracts (NEX-498, D192 rule 2): behaviour points, behaviour incidents,
 * counselling sessions, safeguarding cases with an append-only chronology, and AI risk signals.
 *
 * Counselling notes, safeguarding text and behaviour narratives are special-category data (V-2): sealed under
 * `field_health` by the build and restricted to named roles with an audited read. A learner and their guardians never
 * see safeguarding records. Only risk signals touch AI, and only from the inputs named on `RiskSignalSchema`.
 */

const at = (value: string) => Date.parse(value);
const trimmed = (max: number) => z.string().trim().min(1).max(max);
const issue = (ctx: z.RefinementCtx, path: string, message: string) =>
  ctx.addIssue({ code: "custom", path: [path], message });
const checkTimestamps = (ctx: z.RefinementCtx, v: { createdAt: string; updatedAt: string }) => {
  if (at(v.updatedAt) < at(v.createdAt)) issue(ctx, "updatedAt", "updatedAt is before createdAt");
};

export const BehaviourKindSchema = z.enum(["positive", "negative"]);
export type BehaviourKind = z.infer<typeof BehaviourKindSchema>;

/** Behaviour points (L2, append-only; a correction is an opposite entry). */
const BehaviourPointFields = z.strictObject({
  id: IdSchema,
  tenantId: IdSchema,
  learnerId: IdSchema,
  kind: BehaviourKindSchema,
  category: trimmed(60),
  /** 1–50 for positive, −50…−1 for negative. */
  points: z.int().min(-50).max(50),
  awardedAt: UtcDateTimeSchema,
  awardedByStaffProfileId: IdSchema,
  note: trimmed(300).nullable(),
  clientId: z.uuid(),
  deviceId: IdSchema.nullable(),
});
const checkPoint = (point: { kind: BehaviourKind; points: number }, ctx: z.RefinementCtx) => {
  const ok = point.kind === "positive" ? point.points >= 1 : point.points <= -1;
  if (!ok) issue(ctx, "points", "points must be 1–50 for positive and −50…−1 for negative");
};
export const BehaviourPointSchema = BehaviourPointFields.superRefine(checkPoint);
export type BehaviourPoint = z.infer<typeof BehaviourPointSchema>;

export const BehaviourSeveritySchema = z.enum(["low", "medium", "high"]);
export type BehaviourSeverity = z.infer<typeof BehaviourSeveritySchema>;

/** A behaviour incident; `narrative` is restricted and sealed by the build. */
const BehaviourIncidentFields = z.strictObject({
  id: IdSchema,
  tenantId: IdSchema,
  learnerIds: z.array(IdSchema).min(1).max(20),
  occurredAt: UtcDateTimeSchema,
  place: trimmed(100),
  severity: BehaviourSeveritySchema,
  narrative: trimmed(2000),
  actionTaken: trimmed(500).nullable(),
  /** Required for `high`. */
  guardianNotifiedAt: UtcDateTimeSchema.nullable(),
  escalatedCaseId: IdSchema.nullable(),
  reportedByStaffProfileId: IdSchema,
  createdAt: UtcDateTimeSchema,
  updatedAt: UtcDateTimeSchema,
});
const checkIncident = (
  incident: Pick<
    z.infer<typeof BehaviourIncidentFields>,
    "learnerIds" | "severity" | "guardianNotifiedAt"
  >,
  ctx: z.RefinementCtx,
) => {
  if (new Set(incident.learnerIds).size !== incident.learnerIds.length) {
    issue(ctx, "learnerIds", "learnerIds must be unique");
  }
  if (incident.severity === "high" && incident.guardianNotifiedAt === null) {
    issue(ctx, "guardianNotifiedAt", "A high-severity incident needs a guardian notice");
  }
};
export const BehaviourIncidentSchema = BehaviourIncidentFields.superRefine((incident, ctx) => {
  checkIncident(incident, ctx);
  checkTimestamps(ctx, incident);
});
export type BehaviourIncident = z.infer<typeof BehaviourIncidentSchema>;

export const CounsellingModeSchema = z.enum(["in_person", "online", "phone"]);
export type CounsellingMode = z.infer<typeof CounsellingModeSchema>;

/** A counselling session; `notes` are seen by the counsellor and the restricted roles only. */
const CounsellingSessionFields = z.strictObject({
  id: IdSchema,
  tenantId: IdSchema,
  learnerId: IdSchema,
  counsellorStaffProfileId: IdSchema,
  startsAt: UtcDateTimeSchema,
  durationMinutes: z.int().min(5).max(180),
  mode: CounsellingModeSchema,
  notes: trimmed(4000).nullable(),
  followUpOn: IsoDateSchema.nullable(),
  createdAt: UtcDateTimeSchema,
  updatedAt: UtcDateTimeSchema,
});
export const CounsellingSessionSchema = CounsellingSessionFields.superRefine((session, ctx) =>
  checkTimestamps(ctx, session),
);
export type CounsellingSession = z.infer<typeof CounsellingSessionSchema>;

export const SafeguardingCategorySchema = z.enum([
  "neglect",
  "physical",
  "emotional",
  "sexual",
  "online",
  "self_harm",
  "other",
]);
export type SafeguardingCategory = z.infer<typeof SafeguardingCategorySchema>;

export const SafeguardingLevelSchema = z.enum(["concern", "early_help", "referral", "statutory"]);
export type SafeguardingLevel = z.infer<typeof SafeguardingLevelSchema>;

export const SafeguardingStatusSchema = z.enum(["open", "monitoring", "closed"]);
export type SafeguardingStatus = z.infer<typeof SafeguardingStatusSchema>;

/** A safeguarding case. An outside agency reference appears only as its last 4 characters. */
const SafeguardingCaseFields = z.strictObject({
  id: IdSchema,
  tenantId: IdSchema,
  learnerId: IdSchema,
  category: SafeguardingCategorySchema,
  level: SafeguardingLevelSchema,
  status: SafeguardingStatusSchema,
  leadStaffProfileId: IdSchema,
  openedAt: UtcDateTimeSchema,
  /** Set iff `closed`; not before `openedAt`. */
  closedAt: UtcDateTimeSchema.nullable(),
  externalReferenceLast4: z
    .string()
    .regex(/^[A-Za-z0-9]{4}$/, { message: "Only the last four characters" })
    .nullable(),
  createdAt: UtcDateTimeSchema,
  updatedAt: UtcDateTimeSchema,
});
export const SafeguardingCaseSchema = SafeguardingCaseFields.superRefine((c, ctx) => {
  if ((c.status === "closed") !== (c.closedAt !== null))
    issue(ctx, "closedAt", "closedAt is set iff closed");
  if (c.closedAt !== null && at(c.closedAt) < at(c.openedAt))
    issue(ctx, "closedAt", "closedAt is before openedAt");
  checkTimestamps(ctx, c);
});
export type SafeguardingCase = z.infer<typeof SafeguardingCaseSchema>;

export const SafeguardingEntryKindSchema = z.enum([
  "concern",
  "action",
  "meeting",
  "referral",
  "outcome",
]);
export type SafeguardingEntryKind = z.infer<typeof SafeguardingEntryKindSchema>;

/** One entry in a case chronology (append-only). */
export const SafeguardingChronologyEntrySchema = z.strictObject({
  id: IdSchema,
  tenantId: IdSchema,
  caseId: IdSchema,
  at: UtcDateTimeSchema,
  kind: SafeguardingEntryKindSchema,
  text: trimmed(4000),
  authorStaffProfileId: IdSchema,
});
export type SafeguardingChronologyEntry = z.infer<typeof SafeguardingChronologyEntrySchema>;

export const RiskSignalLevelSchema = z.enum(["watch", "elevated"]);
export type RiskSignalLevel = z.infer<typeof RiskSignalLevelSchema>;

export const RiskDecisionSchema = z.enum(["pending", "acted_on", "dismissed"]);
export type RiskDecision = z.infer<typeof RiskDecisionSchema>;

/**
 * AI risk signal (A-3…A-5). Produced only when the tenant switched signals on after a privacy impact assessment;
 * visible only to trained staff; never shown to the learner or guardian. Reasons come only from attendance,
 * behaviour points and incident counts — never from health, counselling or safeguarding text. A person decides.
 */
export const RiskSignalSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    learnerId: IdSchema,
    aiGenerated: z.literal(true),
    level: RiskSignalLevelSchema,
    reasons: z.array(trimmed(300)).min(1).max(5),
    decision: RiskDecisionSchema,
    decidedByStaffProfileId: IdSchema.nullable(),
    decidedAt: UtcDateTimeSchema.nullable(),
    createdAt: UtcDateTimeSchema,
  })
  .superRefine((signal, ctx) => {
    const decided = signal.decision !== "pending";
    if (
      decided !== (signal.decidedByStaffProfileId !== null) ||
      decided !== (signal.decidedAt !== null)
    ) {
      issue(ctx, "decidedAt", "decider and decidedAt are set iff the signal is decided");
    }
    if (signal.decidedAt !== null && at(signal.decidedAt) < at(signal.createdAt)) {
      issue(ctx, "decidedAt", "decidedAt is before createdAt");
    }
  });
export type RiskSignal = z.infer<typeof RiskSignalSchema>;

export const BehaviourPointInputSchema = BehaviourPointFields.omit({
  id: true,
  tenantId: true,
  awardedByStaffProfileId: true,
}).superRefine(checkPoint);
export type BehaviourPointInput = z.infer<typeof BehaviourPointInputSchema>;
export const BehaviourIncidentInputSchema = BehaviourIncidentFields.omit({
  id: true,
  tenantId: true,
  escalatedCaseId: true,
  reportedByStaffProfileId: true,
  createdAt: true,
  updatedAt: true,
}).superRefine(checkIncident);
export type BehaviourIncidentInput = z.infer<typeof BehaviourIncidentInputSchema>;
export const CounsellingSessionInputSchema = CounsellingSessionFields.pick({
  learnerId: true,
  startsAt: true,
  durationMinutes: true,
  mode: true,
  notes: true,
  followUpOn: true,
});
export type CounsellingSessionInput = z.infer<typeof CounsellingSessionInputSchema>;
export const CounsellingSessionUpdateInputSchema = CounsellingSessionFields.pick({
  notes: true,
  followUpOn: true,
});
export type CounsellingSessionUpdateInput = z.infer<typeof CounsellingSessionUpdateInputSchema>;
export const SafeguardingCaseInputSchema = SafeguardingCaseFields.pick({
  learnerId: true,
  category: true,
  level: true,
  externalReferenceLast4: true,
});
export type SafeguardingCaseInput = z.infer<typeof SafeguardingCaseInputSchema>;
export const BehaviourIncidentEscalateInputSchema = SafeguardingCaseInputSchema;
export type BehaviourIncidentEscalateInput = z.infer<typeof BehaviourIncidentEscalateInputSchema>;
export const SafeguardingCaseUpdateInputSchema = SafeguardingCaseFields.pick({
  level: true,
  status: true,
  leadStaffProfileId: true,
  externalReferenceLast4: true,
})
  .partial()
  .refine((value) => Object.keys(value).length > 0, "At least one field is required");
export type SafeguardingCaseUpdateInput = z.infer<typeof SafeguardingCaseUpdateInputSchema>;
export const SafeguardingChronologyInputSchema = SafeguardingChronologyEntrySchema.pick({
  at: true,
  kind: true,
  text: true,
});
export type SafeguardingChronologyInput = z.infer<typeof SafeguardingChronologyInputSchema>;
export const RiskDecisionInputSchema = z.strictObject({
  decision: z.enum(["acted_on", "dismissed"]),
});
export type RiskDecisionInput = z.infer<typeof RiskDecisionInputSchema>;

export const RiskSignalSettingInputSchema = z
  .strictObject({
    enabled: z.boolean(),
    piaFileId: FileIdSchema.nullable(),
  })
  .refine((value) => !value.enabled || value.piaFileId !== null, {
    path: ["piaFileId"],
    message: "Privacy impact assessment required",
  });
export type RiskSignalSettingInput = z.infer<typeof RiskSignalSettingInputSchema>;
export const RiskSignalSettingSchema = z
  .strictObject({
    tenantId: IdSchema,
    enabled: z.boolean(),
    piaFileId: FileIdSchema.nullable(),
    changedByStaffProfileId: IdSchema.nullable(),
    changedAt: UtcDateTimeSchema.nullable(),
  })
  .refine((value) => (value.changedByStaffProfileId === null) === (value.changedAt === null), {
    path: ["changedAt"],
    message: "Changer and time must be set together",
  });
export type RiskSignalSetting = z.infer<typeof RiskSignalSettingSchema>;


export const WellbeingFileUploadRequestSchema = HealthFileUploadRequestSchema.omit({
  learnerId: true,
}).extend({ purpose: z.literal("pia") });
export type WellbeingFileUploadRequest = z.infer<typeof WellbeingFileUploadRequestSchema>;

export const WellbeingFileUploadSchema = HealthFileUploadSchema;
export type WellbeingFileUpload = z.infer<typeof WellbeingFileUploadSchema>;

export const WellbeingFileSchema = HealthFileSchema.omit({ learnerId: true }).extend({
  purpose: z.literal("pia"),
});
export type WellbeingFile = z.infer<typeof WellbeingFileSchema>;
