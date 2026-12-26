import { z } from "zod";
import { IdSchema, UtcDateTimeSchema } from "./common";
import { JourneyPersonKindSchema } from "./journey";
import { TripStatusSchema } from "./trips";

/**
 * M66 trip movements and missing-learner cases (NEX-834, ENH-M66-007, ENH-M66-008):
 * append-only movements (not travelling, joined, handed over, hospital with a staff member,
 * returned), online-only handover collector checks, and missing-learner cases with per-trip
 * timer, family call ownership, close and two-confirmation M85 escalation.
 */

const trimmed = (max: number) => z.string().trim().min(1).max(max);

export const MovementKindSchema = z.enum([
  "not_travelling",
  "joined",
  "handed_over",
  "hospital",
  "returned",
]);
export type MovementKind = z.infer<typeof MovementKindSchema>;

export const HandoverCollectorKindSchema = z.enum(["guardian", "authorised_person", "self"]);
export type HandoverCollectorKind = z.infer<typeof HandoverCollectorKindSchema>;

export const HandoverVerificationSchema = z.enum([
  "photo_id",
  "password",
  "known_to_staff",
  "pin",
  "self_confirmed",
]);
export type HandoverVerification = z.infer<typeof HandoverVerificationSchema>;

export const MissingCaseStatusSchema = z.enum(["open", "found", "handed_to_emergency"]);
export type MissingCaseStatus = z.infer<typeof MissingCaseStatusSchema>;

export const MissingActionKindSchema = z.enum([
  "family_call_claimed",
  "family_call_made",
  "closed_found",
  "closed_emergency",
]);
export type MissingActionKind = z.infer<typeof MissingActionKindSchema>;

export const TripMovementInputSchema = z
  .strictObject({
    tripId: IdSchema,
    tripVersion: z.int().min(1),
    checkpointId: IdSchema,
    personKind: JourneyPersonKindSchema,
    personRefId: IdSchema,
    kind: MovementKindSchema,
    collectorKind: HandoverCollectorKindSchema.nullable().optional(),
    collectorRefId: IdSchema.nullable().optional(),
    verification: HandoverVerificationSchema.nullable().optional(),
    accompanyingStaffProfileId: IdSchema.nullable().optional(),
    recordedAt: UtcDateTimeSchema,
    clientId: z.uuid(),
    deviceId: IdSchema.nullable().optional(),
  })
  .superRefine((m, ctx) => {
    if (m.kind === "handed_over") {
      if (m.personKind !== "learner") {
        ctx.addIssue({
          code: "custom",
          path: ["personKind"],
          message: "Only learners can be handed over",
        });
      }
      if (!m.collectorKind || !m.verification) {
        ctx.addIssue({
          code: "custom",
          path: ["collectorKind"],
          message: "Collector and verification required",
        });
      }
      if (m.collectorKind === "self") {
        if (m.collectorRefId != null) {
          ctx.addIssue({
            code: "custom",
            path: ["collectorRefId"],
            message: "No collector id for self",
          });
        }
        if (m.verification !== "self_confirmed") {
          ctx.addIssue({
            code: "custom",
            path: ["verification"],
            message: "Self leave uses self_confirmed",
          });
        }
      } else if (m.collectorKind) {
        if (!m.collectorRefId) {
          ctx.addIssue({
            code: "custom",
            path: ["collectorRefId"],
            message: "Collector id required",
          });
        }
        if (m.verification === "self_confirmed") {
          ctx.addIssue({
            code: "custom",
            path: ["verification"],
            message: "Collector verification required",
          });
        }
      }
      if (m.accompanyingStaffProfileId != null) {
        ctx.addIssue({
          code: "custom",
          path: ["accompanyingStaffProfileId"],
          message: "Not allowed for handover",
        });
      }
    } else {
      if (m.collectorKind != null || m.collectorRefId != null || m.verification != null) {
        ctx.addIssue({
          code: "custom",
          path: ["collectorKind"],
          message: "Collector fields are for handovers only",
        });
      }
      if (m.kind === "hospital") {
        if (m.personKind !== "learner") {
          ctx.addIssue({
            code: "custom",
            path: ["personKind"],
            message: "Hospital movement is for learners",
          });
        }
        if (!m.accompanyingStaffProfileId) {
          ctx.addIssue({
            code: "custom",
            path: ["accompanyingStaffProfileId"],
            message: "Accompanying staff required",
          });
        }
      } else if (m.accompanyingStaffProfileId != null) {
        ctx.addIssue({
          code: "custom",
          path: ["accompanyingStaffProfileId"],
          message: "Hospital only",
        });
      }
      if (!m.deviceId) {
        ctx.addIssue({ code: "custom", path: ["deviceId"], message: "Device id required" });
      }
    }
  });
export type TripMovementInput = z.infer<typeof TripMovementInputSchema>;

export const MissingSettingInputSchema = z.strictObject({
  missingAlertMinutes: z.int().min(5).max(120),
});
export type MissingSettingInput = z.infer<typeof MissingSettingInputSchema>;

export const TripMissingActionInputSchema = z
  .strictObject({
    kind: MissingActionKindSchema,
    at: UtcDateTimeSchema,
    checkpointId: IdSchema.nullable().optional(),
    clientId: z.uuid(),
    deviceId: IdSchema.nullable().optional(),
  })
  .superRefine((a, ctx) => {
    if ((a.kind === "closed_found") !== (a.checkpointId != null)) {
      ctx.addIssue({
        code: "custom",
        path: ["checkpointId"],
        message: "Checkpoint required iff closed_found",
      });
    }
  });
export type TripMissingActionInput = z.infer<typeof TripMissingActionInputSchema>;

export const TripMissingEscalateInputSchema = z
  .strictObject({
    confirmedTwice: z.boolean(),
    clientId: z.uuid(),
    deviceId: IdSchema.nullable().optional(),
  })
  .superRefine((e, ctx) => {
    if (!e.confirmedTwice) {
      ctx.addIssue({
        code: "custom",
        path: ["confirmedTwice"],
        message: "Second confirmation required",
      });
    }
  });
export type TripMissingEscalateInput = z.infer<typeof TripMissingEscalateInputSchema>;

export const TripMovementSchema = z.strictObject({
  id: IdSchema,
  checkpointId: IdSchema,
  checkpointName: trimmed(100),
  personKind: JourneyPersonKindSchema,
  personRefId: IdSchema,
  personName: trimmed(200),
  kind: MovementKindSchema,
  collectorKind: HandoverCollectorKindSchema.nullable(),
  verification: HandoverVerificationSchema.nullable(),
  accompanyingStaffProfileId: IdSchema.nullable(),
  accompanyingStaffName: trimmed(200).nullable(),
  recordedAt: UtcDateTimeSchema,
  recordedByStaffProfileId: IdSchema,
  recordedByName: trimmed(200),
});
export type TripMovement = z.infer<typeof TripMovementSchema>;

export const TripMissingCaseSchema = z.strictObject({
  id: IdSchema,
  checkpointId: IdSchema,
  checkpointName: trimmed(100),
  personKind: JourneyPersonKindSchema,
  personRefId: IdSchema,
  personName: trimmed(200),
  status: MissingCaseStatusSchema,
  openedAt: UtcDateTimeSchema,
  openedByStaffProfileId: IdSchema,
  openedByName: trimmed(200),
  lastConfirmedCheckpointId: IdSchema.nullable(),
  lastConfirmedCheckpointName: trimmed(100).nullable(),
  lastConfirmedAt: UtcDateTimeSchema.nullable(),
  lastConfirmedByName: trimmed(200).nullable(),
  familyCallStaffProfileId: IdSchema.nullable(),
  familyCallStaffName: trimmed(200).nullable(),
  familyCallClaimedAt: UtcDateTimeSchema.nullable(),
  familyCallMadeAt: UtcDateTimeSchema.nullable(),
  emergencyEventId: IdSchema.nullable(),
  closedAt: UtcDateTimeSchema.nullable(),
  closedByName: trimmed(200).nullable(),
  foundCheckpointId: IdSchema.nullable(),
  foundCheckpointName: trimmed(100).nullable(),
});
export type TripMissingCase = z.infer<typeof TripMissingCaseSchema>;

export const TripCallContactSchema = z.strictObject({
  staffProfileId: IdSchema,
  name: trimmed(200),
  role: z.enum(["leader", "staff"]),
  phone: trimmed(32).nullable(),
});
export type TripCallContact = z.infer<typeof TripCallContactSchema>;

export const TripAllowedCollectorSchema = z.strictObject({
  learnerId: IdSchema,
  collectorKind: z.enum(["guardian", "authorised_person"]),
  collectorRefId: IdSchema,
  label: trimmed(260),
});
export type TripAllowedCollector = z.infer<typeof TripAllowedCollectorSchema>;

export const TripLearnerAgeSchema = z.strictObject({
  learnerId: IdSchema,
  isMinor: z.boolean(),
});
export type TripLearnerAge = z.infer<typeof TripLearnerAgeSchema>;

export const TripMovementsViewSchema = z.strictObject({
  tripId: IdSchema,
  tripVersion: z.int().min(1),
  tripStatus: TripStatusSchema,
  canManage: z.boolean(),
  canRecord: z.boolean(),
  isLeader: z.boolean(),
  missingAlertMinutes: z.int().min(5).max(120),
  steps: z.array(trimmed(80)),
  staffCallList: z.array(TripCallContactSchema),
  canStartEmergency: z.boolean(),
  activeEmergencyEventId: IdSchema.nullable(),
  learners: z.array(TripLearnerAgeSchema),
  allowedCollectors: z.array(TripAllowedCollectorSchema),
  movements: z.array(TripMovementSchema),
  missingCases: z.array(TripMissingCaseSchema),
});
export type TripMovementsView = z.infer<typeof TripMovementsViewSchema>;
