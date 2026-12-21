import { z } from "zod";
import { IdSchema, NameSchema, UtcDateTimeSchema } from "./common";
import { CollectorKindSchema, PickupVerificationSchema } from "./early-years";

/**
 * M85 emergency, safety & crisis contracts (NEX-496, D192): drills and real events, mass broadcasts, a muster roll
 * that a device keeps offline for days (L3), guardian reunification against M14 authorised pickups, an append-only
 * crisis command log, and AI checklist and message drafts that a person must accept (A-3…A-5).
 */

const at = (value: string) => Date.parse(value);
const trimmed = (max: number) => z.string().trim().min(1).max(max);
const isUnique = (values: readonly unknown[]) => new Set(values).size === values.length;
const uniqueList = <T extends z.ZodType>(item: T, max: number) =>
  z.array(item).min(1).max(max).refine(isUnique, { message: "Values must be unique" });

/** Captured offline through the outbox (L3). */
const offlineFields = {
  clientId: z.uuid(),
  deviceId: IdSchema.nullable(),
  recordedByStaffProfileId: IdSchema,
};

export const EmergencyKindSchema = z.enum([
  "fire",
  "lockdown",
  "shelter",
  "weather",
  "evacuation",
  "medical",
  "other",
]);
export type EmergencyKind = z.infer<typeof EmergencyKindSchema>;

export const EmergencyModeSchema = z.enum(["drill", "real"]);
export type EmergencyMode = z.infer<typeof EmergencyModeSchema>;

export const EmergencyStatusSchema = z.enum(["active", "ended", "cancelled"]);
export type EmergencyStatus = z.infer<typeof EmergencyStatusSchema>;

/** A drill or a real emergency; `campusId` null means every campus of the tenant. */
export const EmergencyEventSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    campusId: IdSchema.nullable(),
    kind: EmergencyKindSchema,
    mode: EmergencyModeSchema,
    title: NameSchema,
    status: EmergencyStatusSchema,
    startedAt: UtcDateTimeSchema,
    /** Set iff not `active`; not before `startedAt`. */
    endedAt: UtcDateTimeSchema.nullable(),
    startedByStaffProfileId: IdSchema,
    createdAt: UtcDateTimeSchema,
    updatedAt: UtcDateTimeSchema,
  })
  .superRefine((event, ctx) => {
    if ((event.status === "active") === (event.endedAt !== null)) {
      ctx.addIssue({
        code: "custom",
        path: ["endedAt"],
        message: "endedAt is set iff the event is not active",
      });
    }
    if (event.endedAt !== null && at(event.endedAt) < at(event.startedAt)) {
      ctx.addIssue({ code: "custom", path: ["endedAt"], message: "endedAt is before startedAt" });
    }
    if (at(event.updatedAt) < at(event.createdAt)) {
      ctx.addIssue({
        code: "custom",
        path: ["updatedAt"],
        message: "updatedAt is before createdAt",
      });
    }
  });
export type EmergencyEvent = z.infer<typeof EmergencyEventSchema>;

export const BroadcastChannelSchema = z.enum(["push", "sms", "email", "panel"]);
export type BroadcastChannel = z.infer<typeof BroadcastChannelSchema>;

export const BroadcastAudienceSchema = z.enum(["staff", "guardians", "learners", "visitors"]);
export type BroadcastAudience = z.infer<typeof BroadcastAudienceSchema>;

const CountSchema = z.int().min(0);

/** A mass message sent during an event. A draft is used only once a person accepted or edited it. */
export const EmergencyBroadcastSchema = z.strictObject({
  id: IdSchema,
  tenantId: IdSchema,
  eventId: IdSchema,
  channels: uniqueList(BroadcastChannelSchema, 4),
  audiences: uniqueList(BroadcastAudienceSchema, 4),
  message: trimmed(500),
  aiDraftId: IdSchema.nullable(),
  sentAt: UtcDateTimeSchema,
  sentByStaffProfileId: IdSchema,
  queued: CountSchema,
  delivered: CountSchema,
  failed: CountSchema,
});
export type EmergencyBroadcast = z.infer<typeof EmergencyBroadcastSchema>;

export const MusterStatusSchema = z.enum(["safe", "missing", "injured", "off_site", "released"]);
export type MusterStatus = z.infer<typeof MusterStatusSchema>;

export const MusterPersonKindSchema = z.enum(["learner", "staff", "visitor"]);
export type MusterPersonKind = z.infer<typeof MusterPersonKindSchema>;

/**
 * One headcount mark (L3, append-only; the latest entry per person wins). No free text: injury details belong to
 * the M61 health centre, never here.
 */
export const MusterEntrySchema = z.strictObject({
  id: IdSchema,
  tenantId: IdSchema,
  eventId: IdSchema,
  personKind: MusterPersonKindSchema,
  /** Role profile id, or the visitor pass id for visitors. */
  personRefId: IdSchema,
  status: MusterStatusSchema,
  assemblyPoint: trimmed(60).nullable(),
  at: UtcDateTimeSchema,
  ...offlineFields,
});
export type MusterEntry = z.infer<typeof MusterEntrySchema>;

const hasCollectorRef = (row: {
  collectorKind: z.infer<typeof CollectorKindSchema>;
  collectorRefId: string | null;
}) =>
  (row.collectorKind === "guardian" || row.collectorKind === "authorised_person") ===
  (row.collectorRefId !== null);
const collectorRefIssue = {
  message: "collectorRefId is set exactly for guardians and authorised people",
  path: ["collectorRefId"],
};

/** A learner handed to a collector after an event (L3). A person releases the child, never a device (D192 rule 1). */
export const ReunificationSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    eventId: IdSchema,
    learnerId: IdSchema,
    collectorKind: CollectorKindSchema,
    /** Guardian or `AuthorisedPickup` id; set exactly for those two collector kinds. */
    collectorRefId: IdSchema.nullable(),
    verification: PickupVerificationSchema,
    releasedAt: UtcDateTimeSchema,
    ...offlineFields,
  })
  .refine(hasCollectorRef, collectorRefIssue);
export type Reunification = z.infer<typeof ReunificationSchema>;

export const CrisisLogKindSchema = z.enum(["decision", "update", "action"]);
export type CrisisLogKind = z.infer<typeof CrisisLogKindSchema>;

/** Crisis command log entry (append-only). `text` is personal data and is sealed by the build. */
export const CrisisLogEntrySchema = z.strictObject({
  id: IdSchema,
  tenantId: IdSchema,
  eventId: IdSchema,
  kind: CrisisLogKindSchema,
  text: trimmed(1000),
  at: UtcDateTimeSchema,
  authorStaffProfileId: IdSchema,
});
export type CrisisLogEntry = z.infer<typeof CrisisLogEntrySchema>;

export const EmergencyAiDraftKindSchema = z.enum(["drill_checklist", "broadcast_message"]);
export type EmergencyAiDraftKind = z.infer<typeof EmergencyAiDraftKindSchema>;

export const EmergencyAiDecisionSchema = z.enum(["pending", "accepted", "edited", "rejected"]);
export type EmergencyAiDecision = z.infer<typeof EmergencyAiDecisionSchema>;

/**
 * AI drill checklist or broadcast draft with reasons and a person's decision (A-3…A-5). A broadcast never sends a
 * draft that is not `accepted` or `edited`. `eventId` is null when planning a drill ahead of time.
 */
export const EmergencyAiDraftSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    eventId: IdSchema.nullable(),
    kind: EmergencyAiDraftKindSchema,
    aiGenerated: z.literal(true),
    text: trimmed(2000),
    reasons: z.array(trimmed(300)).min(1).max(5),
    decision: EmergencyAiDecisionSchema,
    decidedByStaffProfileId: IdSchema.nullable(),
    decidedAt: UtcDateTimeSchema.nullable(),
    createdAt: UtcDateTimeSchema,
  })
  .superRefine((draft, ctx) => {
    const decided = draft.decision !== "pending";
    if (
      decided !== (draft.decidedByStaffProfileId !== null) ||
      decided !== (draft.decidedAt !== null)
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["decidedAt"],
        message: "decider and decidedAt are set iff the draft is decided",
      });
    }
    if (draft.decidedAt !== null && at(draft.decidedAt) < at(draft.createdAt)) {
      ctx.addIssue({
        code: "custom",
        path: ["decidedAt"],
        message: "decidedAt is before createdAt",
      });
    }
  });
export type EmergencyAiDraft = z.infer<typeof EmergencyAiDraftSchema>;

export const EmergencyStartInputSchema = z.strictObject({
  clientId: offlineFields.clientId,
  deviceId: offlineFields.deviceId,
  campusId: EmergencyEventSchema.shape.campusId,
  kind: EmergencyKindSchema,
  mode: EmergencyModeSchema,
  title: NameSchema,
});
export type EmergencyStartInput = z.infer<typeof EmergencyStartInputSchema>;

export const EmergencyFinishInputSchema = z.strictObject({
  clientId: offlineFields.clientId,
  deviceId: offlineFields.deviceId,
});
export type EmergencyFinishInput = z.infer<typeof EmergencyFinishInputSchema>;

export const EmergencyBroadcastInputSchema = EmergencyBroadcastSchema.pick({
  eventId: true,
  channels: true,
  audiences: true,
  message: true,
  aiDraftId: true,
});
export type EmergencyBroadcastInput = z.infer<typeof EmergencyBroadcastInputSchema>;

export const CrisisLogEntryInputSchema = CrisisLogEntrySchema.pick({
  eventId: true,
  kind: true,
  text: true,
});
export type CrisisLogEntryInput = z.infer<typeof CrisisLogEntryInputSchema>;

export const EmergencyAiDecisionInputSchema = z.discriminatedUnion("decision", [
  z.strictObject({ decision: z.literal("edited"), text: trimmed(2000) }),
  z.strictObject({ decision: z.enum(["accepted", "rejected"]) }),
]);
export type EmergencyAiDecisionInput = z.infer<typeof EmergencyAiDecisionInputSchema>;

export const MusterEntryInputSchema = MusterEntrySchema.omit({
  id: true,
  tenantId: true,
  recordedByStaffProfileId: true,
});
export type MusterEntryInput = z.infer<typeof MusterEntryInputSchema>;

export const ReunificationInputSchema = z
  .strictObject({
    eventId: ReunificationSchema.shape.eventId,
    learnerId: ReunificationSchema.shape.learnerId,
    collectorKind: ReunificationSchema.shape.collectorKind,
    collectorRefId: ReunificationSchema.shape.collectorRefId,
    verification: ReunificationSchema.shape.verification,
    releasedAt: ReunificationSchema.shape.releasedAt,
    clientId: offlineFields.clientId,
    deviceId: offlineFields.deviceId,
  })
  .refine(hasCollectorRef, collectorRefIssue);
export type ReunificationInput = z.infer<typeof ReunificationInputSchema>;
