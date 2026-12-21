import { z } from "zod";
import { IdSchema, IsoDateSchema, UtcDateTimeSchema } from "./common";
import { SignedUploadFormSchema } from "./portfolios";

/**
 * M61 health centre contracts (NEX-497, D192 rule 2): clinic visits, medication orders and their append-only
 * administration log, immunisations, structured allergies (checked by M54 meals and M66 trips) and health incidents.
 *
 * Every free-text field here is health data (V-2): sealed under `field_health` by the build, open only to the
 * restricted health roles with an audited read, and never in logs, AI, exports or another learner's view. The M13
 * `HealthFlag` stays the short summary class staff see; M61 holds the detail. No AI fields exist in this file.
 */

const at = (value: string) => Date.parse(value);
const trimmed = (max: number) => z.string().trim().min(1).max(max);
const issue = (ctx: z.RefinementCtx, path: string, message: string) =>
  ctx.addIssue({ code: "custom", path: [path], message });
const checkTimestamps = (ctx: z.RefinementCtx, v: { createdAt: string; updatedAt: string }) => {
  if (at(v.updatedAt) < at(v.createdAt)) issue(ctx, "updatedAt", "updatedAt is before createdAt");
};

/** D126 opaque file id: no URL, no storage path. */
export const FileIdSchema = z.string().regex(/^[A-Za-z0-9_-][A-Za-z0-9_.-]{0,127}$/, {
  message: "Must be an opaque file id",
});

/** Captured offline through the outbox (L2). */
const offlineFields = { clientId: z.uuid(), deviceId: IdSchema.nullable() };

export const PatientKindSchema = z.enum(["learner", "staff"]);
export type PatientKind = z.infer<typeof PatientKindSchema>;

export const ClinicOutcomeSchema = z.enum([
  "returned_to_class",
  "rested",
  "sent_home",
  "referred",
  "hospital",
]);
export type ClinicOutcome = z.infer<typeof ClinicOutcomeSchema>;

/** One visit to the health centre (L2). `outcome` and `leftAt` are set together when the visit closes. */
export const ClinicVisitSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    campusId: IdSchema,
    patientKind: PatientKindSchema,
    /** Role profile id of the learner or staff member. */
    patientRefId: IdSchema,
    arrivedAt: UtcDateTimeSchema,
    leftAt: UtcDateTimeSchema.nullable(),
    complaint: trimmed(300),
    assessment: trimmed(2000).nullable(),
    outcome: ClinicOutcomeSchema.nullable(),
    /** Required for a learner sent home or to hospital. */
    guardianNotifiedAt: UtcDateTimeSchema.nullable(),
    seenByStaffProfileId: IdSchema,
    ...offlineFields,
    createdAt: UtcDateTimeSchema,
    updatedAt: UtcDateTimeSchema,
  })
  .superRefine((visit, ctx) => {
    if ((visit.outcome === null) !== (visit.leftAt === null)) {
      issue(ctx, "leftAt", "outcome and leftAt are set together");
    }
    if (visit.leftAt !== null && at(visit.leftAt) < at(visit.arrivedAt)) {
      issue(ctx, "leftAt", "leftAt is before arrivedAt");
    }
    const needsNotice =
      visit.patientKind === "learner" &&
      (visit.outcome === "sent_home" || visit.outcome === "hospital");
    if (needsNotice && visit.guardianNotifiedAt === null) {
      issue(
        ctx,
        "guardianNotifiedAt",
        "A learner sent home or to hospital needs a guardian notice",
      );
    }
    checkTimestamps(ctx, visit);
  });
export type ClinicVisit = z.infer<typeof ClinicVisitSchema>;

export const MedicationRouteSchema = z.enum(["oral", "inhaled", "topical", "injection", "other"]);
export type MedicationRoute = z.infer<typeof MedicationRouteSchema>;

export const MedicationScheduleSchema = z.enum(["as_needed", "daily", "with_meals", "other"]);
export type MedicationSchedule = z.infer<typeof MedicationScheduleSchema>;

/** Medication the health centre holds and gives to a learner, with the guardian's consent file. */
export const MedicationOrderSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    learnerId: IdSchema,
    name: trimmed(120),
    dose: trimmed(60),
    route: MedicationRouteSchema,
    schedule: MedicationScheduleSchema,
    instructions: trimmed(500),
    startsOn: IsoDateSchema,
    endsOn: IsoDateSchema.nullable(),
    consentFileId: FileIdSchema.nullable(),
    storedAt: trimmed(60),
    createdByStaffProfileId: IdSchema,
    createdAt: UtcDateTimeSchema,
    updatedAt: UtcDateTimeSchema,
  })
  .superRefine((order, ctx) => {
    if (order.endsOn !== null && order.endsOn < order.startsOn)
      issue(ctx, "endsOn", "endsOn is before startsOn");
    checkTimestamps(ctx, order);
  });
export type MedicationOrder = z.infer<typeof MedicationOrderSchema>;

export const MedicationOrderInputSchema = z
  .strictObject(MedicationOrderSchema.shape)
  .omit({
    id: true,
    tenantId: true,
    createdByStaffProfileId: true,
    createdAt: true,
    updatedAt: true,
  })
  .extend({ consentFileId: FileIdSchema })
  .superRefine((order, ctx) => {
    if (order.endsOn !== null && order.endsOn < order.startsOn)
      issue(ctx, "endsOn", "endsOn is before startsOn");
  });
export type MedicationOrderInput = z.infer<typeof MedicationOrderInputSchema>;

export const MedicationOrderEndInputSchema = z.strictObject({ endsOn: IsoDateSchema });
export type MedicationOrderEndInput = z.infer<typeof MedicationOrderEndInputSchema>;

export const AdministrationOutcomeSchema = z.enum(["given", "refused", "missed", "not_available"]);
export type AdministrationOutcome = z.infer<typeof AdministrationOutcomeSchema>;

/** One dose given or not (L2, append-only; a correction is a new entry). */
export const MedicationAdministrationSchema = z.strictObject({
  id: IdSchema,
  tenantId: IdSchema,
  orderId: IdSchema,
  givenAt: UtcDateTimeSchema,
  outcome: AdministrationOutcomeSchema,
  note: trimmed(300).nullable(),
  givenByStaffProfileId: IdSchema,
  ...offlineFields,
});
export type MedicationAdministration = z.infer<typeof MedicationAdministrationSchema>;

export const ImmunisationSourceSchema = z.enum(["clinic", "guardian_record", "outside_provider"]);
export type ImmunisationSource = z.infer<typeof ImmunisationSourceSchema>;

export const ImmunisationSchema = z.strictObject({
  id: IdSchema,
  tenantId: IdSchema,
  learnerId: IdSchema,
  vaccine: trimmed(80),
  doseNumber: z.int().min(1).max(10),
  givenOn: IsoDateSchema,
  source: ImmunisationSourceSchema,
  evidenceFileId: FileIdSchema.nullable(),
  recordedByStaffProfileId: IdSchema,
  createdAt: UtcDateTimeSchema,
});
export type Immunisation = z.infer<typeof ImmunisationSchema>;

/** The 14 EU food allergens (Regulation 1169/2011), used by M54 menus to block a meal. */
export const AllergenTagSchema = z.enum([
  "gluten",
  "crustaceans",
  "eggs",
  "fish",
  "peanuts",
  "soy",
  "milk",
  "tree_nuts",
  "celery",
  "mustard",
  "sesame",
  "sulphites",
  "lupin",
  "molluscs",
]);
export type AllergenTag = z.infer<typeof AllergenTagSchema>;

export const AllergySeveritySchema = z.enum(["mild", "moderate", "severe", "anaphylaxis"]);
export type AllergySeverity = z.infer<typeof AllergySeveritySchema>;

export const AllergySchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    learnerId: IdSchema,
    allergen: trimmed(80),
    allergenTags: z.array(AllergenTagSchema).max(14),
    severity: AllergySeveritySchema,
    reaction: trimmed(300).nullable(),
    /** Required for anaphylaxis. */
    emergencyPlanFileId: FileIdSchema.nullable(),
    verifiedByStaffProfileId: IdSchema.nullable(),
    createdAt: UtcDateTimeSchema,
    updatedAt: UtcDateTimeSchema,
  })
  .superRefine((allergy, ctx) => {
    checkAllergy(allergy, ctx);
    checkTimestamps(ctx, allergy);
  });
export type Allergy = z.infer<typeof AllergySchema>;

export const InjuryLevelSchema = z.enum(["none", "minor", "needs_treatment", "serious"]);
export type InjuryLevel = z.infer<typeof InjuryLevelSchema>;

/** A learner hurt or taken ill on campus; linked to an M85 event when it happened during one. */
export const HealthIncidentSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    campusId: IdSchema,
    learnerId: IdSchema,
    occurredAt: UtcDateTimeSchema,
    place: trimmed(100),
    description: trimmed(2000),
    injury: InjuryLevelSchema,
    emergencyEventId: IdSchema.nullable(),
    clinicVisitId: IdSchema.nullable(),
    /** Required unless there was no injury. */
    guardianNotifiedAt: UtcDateTimeSchema.nullable(),
    reportedByStaffProfileId: IdSchema,
    createdAt: UtcDateTimeSchema,
  })
  .superRefine(checkIncidentNotice);
export type HealthIncident = z.infer<typeof HealthIncidentSchema>;

function checkAllergy(
  allergy: Pick<Allergy, "allergenTags" | "severity" | "emergencyPlanFileId">,
  ctx: z.RefinementCtx,
) {
  if (new Set(allergy.allergenTags).size !== allergy.allergenTags.length) {
    issue(ctx, "allergenTags", "Allergen tags must be unique");
  }
  if (allergy.severity === "anaphylaxis" && allergy.emergencyPlanFileId === null) {
    issue(ctx, "emergencyPlanFileId", "Anaphylaxis needs an emergency plan");
  }
}

function checkIncidentNotice(
  incident: Pick<HealthIncident, "injury" | "guardianNotifiedAt">,
  ctx: z.RefinementCtx,
) {
  if (incident.injury !== "none" && incident.guardianNotifiedAt === null) {
    issue(ctx, "guardianNotifiedAt", "An injury needs a guardian notice");
  }
}

const visitFields = ClinicVisitSchema.shape;
export const ClinicVisitOpenInputSchema = z.strictObject({
  ...offlineFields,
  campusId: visitFields.campusId,
  patientKind: visitFields.patientKind,
  patientRefId: visitFields.patientRefId,
  arrivedAt: visitFields.arrivedAt,
  complaint: visitFields.complaint,
});
export type ClinicVisitOpenInput = z.infer<typeof ClinicVisitOpenInputSchema>;

/** Validate the learner notice and departure time against the stored visit when applying this input. */
export const ClinicVisitCloseInputSchema = z.strictObject({
  leftAt: UtcDateTimeSchema,
  assessment: visitFields.assessment,
  outcome: ClinicOutcomeSchema,
  guardianNotifiedAt: visitFields.guardianNotifiedAt,
});
export type ClinicVisitCloseInput = z.infer<typeof ClinicVisitCloseInputSchema>;

export const MedicationAdministrationInputSchema = MedicationAdministrationSchema.omit({
  id: true,
  tenantId: true,
  givenByStaffProfileId: true,
});
export type MedicationAdministrationInput = z.infer<typeof MedicationAdministrationInputSchema>;

const allergyFields = AllergySchema.shape;
const allergyInput = z.strictObject({
  allergen: allergyFields.allergen,
  allergenTags: allergyFields.allergenTags,
  severity: allergyFields.severity,
  reaction: allergyFields.reaction,
  emergencyPlanFileId: allergyFields.emergencyPlanFileId,
});
export const AllergyInputSchema = allergyInput
  .extend({ learnerId: allergyFields.learnerId })
  .superRefine(checkAllergy);
export type AllergyInput = z.infer<typeof AllergyInputSchema>;
export const AllergyUpdateInputSchema = allergyInput.superRefine(checkAllergy);
export type AllergyUpdateInput = z.infer<typeof AllergyUpdateInputSchema>;

export const ImmunisationInputSchema = ImmunisationSchema.omit({
  id: true,
  tenantId: true,
  recordedByStaffProfileId: true,
  createdAt: true,
});
export type ImmunisationInput = z.infer<typeof ImmunisationInputSchema>;

export const HealthIncidentInputSchema = z
  .strictObject(HealthIncidentSchema.shape)
  .omit({ id: true, tenantId: true, reportedByStaffProfileId: true, createdAt: true })
  .superRefine(checkIncidentNotice);
export type HealthIncidentInput = z.infer<typeof HealthIncidentInputSchema>;

export const HealthFilePurposeSchema = z.enum([
  "allergy_plan",
  "immunisation_evidence",
  "medication_consent",
]);
export type HealthFilePurpose = z.infer<typeof HealthFilePurposeSchema>;

const healthFileFields = {
  purpose: HealthFilePurposeSchema,
  learnerId: IdSchema,
  contentType: z.enum(["application/pdf", "image/jpeg", "image/png"]),
  sizeBytes: z
    .int()
    .min(1)
    .max(10 * 1024 * 1024),
};

export const HealthFileUploadRequestSchema = z.strictObject({
  ...healthFileFields,
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
});
export type HealthFileUploadRequest = z.infer<typeof HealthFileUploadRequestSchema>;

export const HealthFileUploadSchema = z.strictObject({
  fileId: FileIdSchema,
  upload: SignedUploadFormSchema,
});
export type HealthFileUpload = z.infer<typeof HealthFileUploadSchema>;

export const HealthFileSchema = z.strictObject({
  id: FileIdSchema,
  tenantId: IdSchema,
  ...healthFileFields,
  uploadedByStaffProfileId: IdSchema,
  completedAt: UtcDateTimeSchema,
});
export type HealthFile = z.infer<typeof HealthFileSchema>;
