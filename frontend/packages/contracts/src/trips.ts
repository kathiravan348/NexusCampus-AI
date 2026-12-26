import { z } from "zod";
import {
  CurrencyCodeSchema,
  IdSchema,
  IsoDateSchema,
  MinorUnitsSchema,
  NameSchema,
  UtcDateTimeSchema,
} from "./common";
import { SignedUploadFormSchema } from "./portfolios";
import { AllergySchema, MedicationOrderSchema } from "./health";

/**
 * M66 trips & consent contracts (NEX-506, D192 rules 1, 3 and 6): trips with numbered versions, a risk assessment per
 * version with AI drafts a person accepts (A-3…A-5), guardian consent tied to the version it was given for, payments
 * from the M56 wallet or a provider, and roll calls the trip leader takes offline (L2).
 */

const at = (value: string) => Date.parse(value);
const trimmed = (max: number) => z.string().trim().min(1).max(max);
const issue = (ctx: z.RefinementCtx, path: string, message: string) =>
  ctx.addIssue({ code: "custom", path: [path], message });
const isUnique = (values: readonly unknown[]) => new Set(values).size === values.length;

/** D126 opaque file id: no URL, no storage path. */
const FileIdSchema = z.string().regex(/^[A-Za-z0-9_-][A-Za-z0-9_.-]{0,127}$/, {
  message: "Must be an opaque file id",
});

export const TripStatusSchema = z.enum([
  "planning",
  "open_for_consent",
  "confirmed",
  "running",
  "completed",
  "cancelled",
]);
export type TripStatus = z.infer<typeof TripStatusSchema>;

export const TripOccasionKindSchema = z.enum([
  "trip",
  "event",
  "match",
  "exam",
  "camp",
  "industrial_visit",
]);
export type TripOccasionKind = z.infer<typeof TripOccasionKindSchema>;

export const LinkedTripOccasionKindSchema = z.enum(["event", "match", "exam"]);
export type LinkedTripOccasionKind = z.infer<typeof LinkedTripOccasionKindSchema>;

const LINKED_OCCASIONS = new Set<TripOccasionKind>(["event", "match", "exam"]);

export const TripSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    campusId: IdSchema,
    title: NameSchema,
    leaderStaffProfileId: IdSchema,
    staffStaffProfileIds: z.array(IdSchema).max(20),
    learnerIds: z.array(IdSchema).min(1).max(500),
    consentLearnerIds: z.array(IdSchema).optional(),
    currentVersion: z.int().min(1),
    status: TripStatusSchema,
    occasionKind: TripOccasionKindSchema.optional(),
    sourceRefId: IdSchema.nullable().optional(),
    createdAt: UtcDateTimeSchema,
    updatedAt: UtcDateTimeSchema,
  })
  .superRefine((trip, ctx) => {
    if (!isUnique(trip.staffStaffProfileIds))
      issue(ctx, "staffStaffProfileIds", "Staff must be unique");
    if (trip.staffStaffProfileIds.includes(trip.leaderStaffProfileId)) {
      issue(ctx, "staffStaffProfileIds", "The leader is not listed again as staff");
    }
    if (!isUnique(trip.learnerIds)) issue(ctx, "learnerIds", "Learners must be unique");
    if (at(trip.updatedAt) < at(trip.createdAt))
      issue(ctx, "updatedAt", "updatedAt is before createdAt");
    if (trip.occasionKind !== undefined) {
      const linked = LINKED_OCCASIONS.has(trip.occasionKind);
      if (linked !== (trip.sourceRefId != null)) {
        issue(ctx, "sourceRefId", "sourceRefId is set iff occasionKind is event, match or exam");
      }
    }
  });
export type Trip = z.infer<typeof TripSchema>;

export const ItineraryStopSchema = z.strictObject({
  at: UtcDateTimeSchema,
  place: trimmed(100),
  activity: trimmed(200),
});
export type ItineraryStop = z.infer<typeof ItineraryStopSchema>;

/** One version of a trip's plan. Consent is given for a version; a new version asks again (D192 rule 6). */
export const TripVersionSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    tripId: IdSchema,
    version: z.int().min(1),
    departsAt: UtcDateTimeSchema,
    returnsAt: UtcDateTimeSchema,
    destination: trimmed(200),
    itinerary: z.array(ItineraryStopSchema).min(1).max(30),
    /** Whether the trip crosses a date in the campus time zone (server check). */
    overnight: z.boolean(),
    costPerLearner: MinorUnitsSchema.min(0),
    currency: CurrencyCodeSchema,
    /** Required for version > 1; null for version 1. */
    changeSummary: trimmed(300).nullable(),
    createdAt: UtcDateTimeSchema,
  })
  .superRefine((v, ctx) => {
    if (at(v.returnsAt) <= at(v.departsAt))
      issue(ctx, "returnsAt", "returnsAt must be after departsAt");
    if (v.itinerary.some((stop, i) => i > 0 && at(stop.at) < at(v.itinerary[i - 1]!.at))) {
      issue(ctx, "itinerary", "itinerary times must not go backwards");
    }
    if (v.version > 1 !== (v.changeSummary !== null)) {
      issue(ctx, "changeSummary", "changeSummary is set iff the version is above 1");
    }
  });
export type TripVersion = z.infer<typeof TripVersionSchema>;

const RiskLevelValueSchema = z.int().min(1).max(5);

export const TripHazardSchema = z.strictObject({
  hazard: trimmed(200),
  likelihood: RiskLevelValueSchema,
  severity: RiskLevelValueSchema,
  controls: trimmed(500),
});
export type TripHazard = z.infer<typeof TripHazardSchema>;

export const RiskAssessmentSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    tripVersionId: IdSchema,
    hazards: z.array(TripHazardSchema).min(1).max(40),
    aiDraftId: IdSchema.nullable(),
    approvedByStaffProfileId: IdSchema.nullable(),
    approvedAt: UtcDateTimeSchema.nullable(),
    createdAt: UtcDateTimeSchema,
  })
  .refine((r) => (r.approvedByStaffProfileId === null) === (r.approvedAt === null), {
    message: "approver and approvedAt are set together",
    path: ["approvedAt"],
  });
export type RiskAssessment = z.infer<typeof RiskAssessmentSchema>;

export const TripAiDecisionSchema = z.enum(["pending", "accepted", "edited", "rejected"]);
export type TripAiDecision = z.infer<typeof TripAiDecisionSchema>;

/** AI risk assessment draft; a person accepts or edits it before it becomes the assessment. */
export const TripAiDraftSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    tripVersionId: IdSchema,
    aiGenerated: z.literal(true),
    hazards: z.array(TripHazardSchema).min(1).max(40),
    reasons: z.array(trimmed(300)).min(1).max(5),
    decision: TripAiDecisionSchema,
    decidedByStaffProfileId: IdSchema.nullable(),
    decidedAt: UtcDateTimeSchema.nullable(),
    createdAt: UtcDateTimeSchema,
  })
  .superRefine((d, ctx) => {
    const decided = d.decision !== "pending";
    if (decided !== (d.decidedByStaffProfileId !== null) || decided !== (d.decidedAt !== null)) {
      issue(ctx, "decidedAt", "decider and decidedAt are set iff the draft is decided");
    }
    if (d.decidedAt !== null && at(d.decidedAt) < at(d.createdAt))
      issue(ctx, "decidedAt", "decidedAt is before createdAt");
  });
export type TripAiDraft = z.infer<typeof TripAiDraftSchema>;

export const ConsentDecisionSchema = z.enum(["given", "refused", "withdrawn"]);
export type ConsentDecision = z.infer<typeof ConsentDecisionSchema>;

export const ConsentSignatureMethodSchema = z.enum(["portal_click", "otp", "paper_scan"]);
export type ConsentSignatureMethod = z.infer<typeof ConsentSignatureMethodSchema>;

/**
 * A guardian's consent decision (append-only; the latest per guardian and learner wins). Consent counts only for the
 * version it names; a new version needs a new `given`. `medicalNoteShared` lets the trip leader see the learner's M61
 * allergy and medication summary for this trip.
 */
export const TripConsentSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    tripId: IdSchema,
    tripVersion: z.int().min(1),
    learnerId: IdSchema,
    guardianPersonId: IdSchema,
    decision: ConsentDecisionSchema,
    medicalNoteShared: z.boolean(),
    at: UtcDateTimeSchema,
    signatureMethod: ConsentSignatureMethodSchema,
    /** Set iff `paper_scan`. */
    paperFileId: FileIdSchema.nullable(),
  })
  .refine((c) => (c.signatureMethod === "paper_scan") === (c.paperFileId !== null), {
    message: "paperFileId is set iff a paper scan",
    path: ["paperFileId"],
  });
export type TripConsent = z.infer<typeof TripConsentSchema>;

/** Leader only, trip dates only, current consent with medicalNoteShared; audited, never cached or sent to AI. */
export const TripMedicalSummarySchema = z.strictObject({
  tripId: IdSchema,
  learnerId: IdSchema,
  allergies: z
    .array(
      z.strictObject(AllergySchema.shape).pick({ allergen: true, severity: true, reaction: true }),
    )
    .max(20),
  medications: z
    .array(
      z.strictObject(MedicationOrderSchema.shape).pick({
        name: true,
        dose: true,
        route: true,
        schedule: true,
        instructions: true,
      }),
    )
    .max(20),
  availableFrom: IsoDateSchema,
  availableTo: IsoDateSchema,
});
export type TripMedicalSummary = z.infer<typeof TripMedicalSummarySchema>;

export const TripPaymentMethodSchema = z.enum(["wallet", "online", "waived"]);
export type TripPaymentMethod = z.infer<typeof TripPaymentMethodSchema>;

export const TripPaymentSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    tripId: IdSchema,
    learnerId: IdSchema,
    amount: MinorUnitsSchema.min(1),
    currency: CurrencyCodeSchema,
    method: TripPaymentMethodSchema,
    /** Set iff `wallet`. */
    walletEntryId: IdSchema.nullable(),
    /** Set iff `online`. */
    providerReference: trimmed(100).nullable(),
    /** Set iff `waived`. */
    waivedByStaffProfileId: IdSchema.nullable(),
    at: UtcDateTimeSchema,
  })
  .superRefine((p, ctx) => {
    if ((p.method === "wallet") !== (p.walletEntryId !== null))
      issue(ctx, "walletEntryId", "walletEntryId iff wallet");
    if ((p.method === "online") !== (p.providerReference !== null)) {
      issue(ctx, "providerReference", "providerReference iff online");
    }
    if ((p.method === "waived") !== (p.waivedByStaffProfileId !== null)) {
      issue(ctx, "waivedByStaffProfileId", "waivedByStaffProfileId iff waived");
    }
  });
export type TripPayment = z.infer<typeof TripPaymentSchema>;

/** The full wallet credit of one payment of a cancelled trip (append-only, once per payment). */
export const TripRefundSchema = z.strictObject({
  id: IdSchema,
  tenantId: IdSchema,
  tripId: IdSchema,
  tripPaymentId: IdSchema,
  learnerId: IdSchema,
  amount: MinorUnitsSchema.min(1),
  currency: CurrencyCodeSchema,
  walletEntryId: IdSchema,
  recordedByStaffProfileId: IdSchema,
  at: UtcDateTimeSchema,
});
export type TripRefund = z.infer<typeof TripRefundSchema>;

export const TripRefundRunSchema = z.strictObject({
  tripId: IdSchema,
  /** Every refund of the trip, old and new. */
  refunds: z.array(TripRefundSchema),
  /** Online payments: a person refunds these with the payment provider. */
  otherPaymentCount: z.int().min(0),
});
export type TripRefundRun = z.infer<typeof TripRefundRunSchema>;

export const TripRollCallStatusSchema = z.enum(["present", "missing", "with_guardian"]);
export type TripRollCallStatus = z.infer<typeof TripRollCallStatusSchema>;

/** A headcount at one point of the trip (L2; recorded on the leader's device). */
export const TripRollCallSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    tripId: IdSchema,
    point: trimmed(100),
    takenAt: UtcDateTimeSchema,
    takenByStaffProfileId: IdSchema,
    marks: z
      .array(z.strictObject({ learnerId: IdSchema, status: TripRollCallStatusSchema }))
      .min(1)
      .max(500),
    clientId: z.uuid(),
    deviceId: IdSchema.nullable(),
  })
  .refine((r) => isUnique(r.marks.map((m) => m.learnerId)), {
    message: "One mark per learner",
    path: ["marks"],
  });
export type TripRollCall = z.infer<typeof TripRollCallSchema>;

export const TripInputSchema = z
  .strictObject({
    campusId: TripSchema.shape.campusId,
    title: NameSchema,
    leaderStaffProfileId: IdSchema,
    staffStaffProfileIds: TripSchema.shape.staffStaffProfileIds,
    learnerIds: TripSchema.shape.learnerIds,
    occasionKind: TripOccasionKindSchema.optional(),
    sourceRefId: IdSchema.nullable().optional(),
  })
  .refine(
    (t) =>
      isUnique(t.staffStaffProfileIds) && !t.staffStaffProfileIds.includes(t.leaderStaffProfileId),
    { path: ["staffStaffProfileIds"] },
  )
  .refine((t) => isUnique(t.learnerIds), { path: ["learnerIds"] })
  .superRefine((t, ctx) => {
    const kind = t.occasionKind ?? "trip";
    const linked = LINKED_OCCASIONS.has(kind);
    if (linked !== (t.sourceRefId != null)) {
      issue(ctx, "sourceRefId", "sourceRefId is set iff occasionKind is event, match or exam");
    }
  });
export type TripInput = z.infer<typeof TripInputSchema>;

export const TripVersionInputSchema = z
  .strictObject({
    departsAt: UtcDateTimeSchema,
    returnsAt: UtcDateTimeSchema,
    destination: TripVersionSchema.shape.destination,
    itinerary: TripVersionSchema.shape.itinerary,
    costPerLearner: TripVersionSchema.shape.costPerLearner,
    currency: CurrencyCodeSchema,
    changeSummary: TripVersionSchema.shape.changeSummary,
  })
  .refine((v) => at(v.returnsAt) > at(v.departsAt), { path: ["returnsAt"] })
  .refine((v) => !v.itinerary.some((s, i) => i > 0 && at(s.at) < at(v.itinerary[i - 1]!.at)), {
    path: ["itinerary"],
  });
export type TripVersionInput = z.infer<typeof TripVersionInputSchema>;
export const TripCreateInputSchema = z.strictObject({
  trip: TripInputSchema,
  version: TripVersionInputSchema,
});
export type TripCreateInput = z.infer<typeof TripCreateInputSchema>;
export const TripLifecycleInputSchema = z.strictObject({
  action: z.enum(["open_consent", "confirm", "start", "complete", "cancel"]),
});
export type TripLifecycleInput = z.infer<typeof TripLifecycleInputSchema>;
export const RiskAssessmentInputSchema = z.strictObject({
  tripId: IdSchema,
  hazards: RiskAssessmentSchema.shape.hazards,
});
export type RiskAssessmentInput = z.infer<typeof RiskAssessmentInputSchema>;
export const TripAiDraftDecisionInputSchema = z
  .strictObject({
    decision: z.enum(["accepted", "edited", "rejected"]),
    hazards: RiskAssessmentSchema.shape.hazards.optional(),
  })
  .refine((d) => (d.decision === "edited") === (d.hazards !== undefined), { path: ["hazards"] });
export type TripAiDraftDecisionInput = z.infer<typeof TripAiDraftDecisionInputSchema>;
export const TripConsentInputSchema = z
  .strictObject({
    tripId: IdSchema,
    learnerId: IdSchema,
    guardianPersonId: IdSchema.nullable(),
    tripVersion: z.int().positive().optional(),
    decision: ConsentDecisionSchema,
    medicalNoteShared: z.boolean(),
    signatureMethod: ConsentSignatureMethodSchema,
    paperFileId: FileIdSchema.nullable(),
  })
  .refine((c) => (c.signatureMethod === "paper_scan") === (c.paperFileId !== null), {
    path: ["paperFileId"],
  })
  .refine((c) => (c.signatureMethod === "paper_scan") === (c.guardianPersonId !== null), {
    path: ["guardianPersonId"],
  });
export type TripConsentInput = z.infer<typeof TripConsentInputSchema>;
export const TripPaymentInputSchema = z
  .strictObject({
    tripId: IdSchema,
    learnerId: IdSchema,
    method: TripPaymentMethodSchema,
    providerReference: TripPaymentSchema.shape.providerReference,
  })
  .refine((p) => (p.method === "online") === (p.providerReference !== null), {
    path: ["providerReference"],
  });
export type TripPaymentInput = z.infer<typeof TripPaymentInputSchema>;
export const TripRollCallInputSchema = z
  .strictObject({
    tripId: IdSchema,
    point: TripRollCallSchema.shape.point,
    takenAt: UtcDateTimeSchema,
    marks: TripRollCallSchema.shape.marks,
    clientId: z.uuid(),
    deviceId: IdSchema,
  })
  .refine((r) => isUnique(r.marks.map((m) => m.learnerId)), { path: ["marks"] });
export type TripRollCallInput = z.infer<typeof TripRollCallInputSchema>;

const TripConsentFileContentTypeSchema = z.enum(["application/pdf", "image/jpeg", "image/png"]);
const TripConsentFileSizeSchema = z
  .int()
  .min(1)
  .max(10 * 1024 * 1024);

export const TripConsentFileUploadRequestSchema = z.strictObject({
  tripId: IdSchema,
  learnerId: IdSchema,
  contentType: TripConsentFileContentTypeSchema,
  sizeBytes: TripConsentFileSizeSchema,
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
});
export type TripConsentFileUploadRequest = z.infer<typeof TripConsentFileUploadRequestSchema>;

export const TripConsentFileUploadSchema = z.strictObject({
  fileId: FileIdSchema,
  upload: SignedUploadFormSchema,
});
export type TripConsentFileUpload = z.infer<typeof TripConsentFileUploadSchema>;

export const TripConsentFileSchema = z.strictObject({
  id: FileIdSchema,
  tenantId: IdSchema,
  tripId: IdSchema,
  learnerId: IdSchema,
  contentType: TripConsentFileContentTypeSchema,
  sizeBytes: TripConsentFileSizeSchema,
  uploadedByStaffProfileId: IdSchema,
  completedAt: UtcDateTimeSchema,
});
export type TripConsentFile = z.infer<typeof TripConsentFileSchema>;
