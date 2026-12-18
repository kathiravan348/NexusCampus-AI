import { z } from "zod";
import {
  CountryCodeSchema,
  IdSchema,
  IsoDateSchema,
  NameSchema,
  UtcDateTimeSchema,
} from "./common";

/**
 * M69 international & mobility contracts (NEX-509, D192 rules 5 and 7): international learner profiles, passports and
 * visas as document kind + last 4 + D126 file ids only, exchange agreements and enrolments, credit transfer a person
 * decides, and an AI document checklist assistant (A-3…A-5) that never sees a document number.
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
/** Only the last four characters of a document number (D192 rule 5). */
const LastFourSchema = z
  .string()
  .regex(/^[A-Za-z0-9]{4}$/, { message: "Only the last four characters" });
const CreditsSchema = z.number().min(0).max(60).multipleOf(0.5);

/** Checks a decision's person and time are set iff decided, and not before `createdAt`. */
function checkDecided(
  ctx: z.RefinementCtx,
  decided: boolean,
  record: { decidedByStaffProfileId: string | null; decidedAt: string | null; createdAt: string },
) {
  if (
    decided !== (record.decidedByStaffProfileId !== null) ||
    decided !== (record.decidedAt !== null)
  ) {
    issue(ctx, "decidedAt", "decider and decidedAt are set iff decided");
  }
  if (record.decidedAt !== null && at(record.decidedAt) < at(record.createdAt)) {
    issue(ctx, "decidedAt", "decidedAt is before createdAt");
  }
}

export const InternationalSponsorSchema = z.enum([
  "self",
  "family",
  "scholarship",
  "employer",
  "government",
]);
export type InternationalSponsor = z.infer<typeof InternationalSponsorSchema>;

/** An international learner. Never a full passport number (D192 rule 5). */
const InternationalProfileFields = z.strictObject({
  id: IdSchema,
  tenantId: IdSchema,
  learnerId: IdSchema,
  nationality: CountryCodeSchema,
  secondNationality: CountryCodeSchema.nullable(),
  passportLast4: LastFourSchema,
  passportExpiresOn: IsoDateSchema,
  passportFileIds: z.array(FileIdSchema).max(3),
  sponsor: InternationalSponsorSchema,
  arrivalOn: IsoDateSchema.nullable(),
  createdAt: UtcDateTimeSchema,
  updatedAt: UtcDateTimeSchema,
});
export const InternationalProfileSchema = InternationalProfileFields.superRefine((p, ctx) => {
  if (p.secondNationality === p.nationality) {
    issue(ctx, "secondNationality", "secondNationality must differ from nationality");
  }
  if (at(p.updatedAt) < at(p.createdAt)) issue(ctx, "updatedAt", "updatedAt is before createdAt");
});
export type InternationalProfile = z.infer<typeof InternationalProfileSchema>;

export const VisaKindSchema = z.enum(["student", "exchange", "dependant", "work", "other"]);
export type VisaKind = z.infer<typeof VisaKindSchema>;

export const VisaStatusSchema = z.enum(["planned", "applied", "granted", "refused", "expired"]);
export type VisaStatus = z.infer<typeof VisaStatusSchema>;

const VisaRecordFields = z.strictObject({
  id: IdSchema,
  tenantId: IdSchema,
  learnerId: IdSchema,
  country: CountryCodeSchema,
  kind: VisaKindSchema,
  referenceLast4: LastFourSchema.nullable(),
  status: VisaStatusSchema,
  /** Set iff `granted` or `expired`. */
  issuedOn: IsoDateSchema.nullable(),
  /** Set iff `granted` or `expired`; after `issuedOn`. */
  expiresOn: IsoDateSchema.nullable(),
  conditions: trimmed(300).nullable(),
  fileIds: z.array(FileIdSchema).max(5),
  createdAt: UtcDateTimeSchema,
  updatedAt: UtcDateTimeSchema,
});
export const VisaRecordSchema = VisaRecordFields.superRefine((v, ctx) => {
  const issued = v.status === "granted" || v.status === "expired";
  if (issued !== (v.issuedOn !== null) || issued !== (v.expiresOn !== null)) {
    issue(ctx, "issuedOn", "issuedOn and expiresOn are set iff granted or expired");
  }
  if (v.issuedOn !== null && v.expiresOn !== null && v.expiresOn <= v.issuedOn) {
    issue(ctx, "expiresOn", "expiresOn must be after issuedOn");
  }
  if (at(v.updatedAt) < at(v.createdAt)) issue(ctx, "updatedAt", "updatedAt is before createdAt");
});
export type VisaRecord = z.infer<typeof VisaRecordSchema>;

export const ExchangeDirectionSchema = z.enum(["inbound", "outbound", "both"]);
export type ExchangeDirection = z.infer<typeof ExchangeDirectionSchema>;

export const ExchangeCreditSystemSchema = z.enum(["ects", "us_credit", "cbcs", "other"]);
export type ExchangeCreditSystem = z.infer<typeof ExchangeCreditSystemSchema>;

export const ExchangeAgreementStatusSchema = z.enum(["draft", "active", "expired"]);
export type ExchangeAgreementStatus = z.infer<typeof ExchangeAgreementStatusSchema>;

const ExchangeAgreementFields = z.strictObject({
  id: IdSchema,
  tenantId: IdSchema,
  partnerName: NameSchema,
  partnerCountry: CountryCodeSchema,
  direction: ExchangeDirectionSchema,
  startsOn: IsoDateSchema,
  endsOn: IsoDateSchema,
  seatsPerYear: z.int().min(1).max(500),
  creditSystem: ExchangeCreditSystemSchema,
  status: ExchangeAgreementStatusSchema,
  createdAt: UtcDateTimeSchema,
});
export const ExchangeAgreementSchema = ExchangeAgreementFields.refine(
  (a) => a.endsOn > a.startsOn,
  {
    message: "endsOn must be after startsOn",
    path: ["endsOn"],
  },
);
export type ExchangeAgreement = z.infer<typeof ExchangeAgreementSchema>;

export const ExchangeEnrolmentStatusSchema = z.enum([
  "nominated",
  "accepted",
  "in_progress",
  "completed",
  "withdrawn",
]);
export type ExchangeEnrolmentStatus = z.infer<typeof ExchangeEnrolmentStatusSchema>;

export const ExchangeEnrolmentSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    agreementId: IdSchema,
    learnerId: IdSchema,
    direction: ExchangeDirectionSchema.exclude(["both"]),
    term: trimmed(40),
    status: ExchangeEnrolmentStatusSchema,
    createdAt: UtcDateTimeSchema,
    updatedAt: UtcDateTimeSchema,
  })
  .refine((e) => at(e.updatedAt) >= at(e.createdAt), {
    message: "updatedAt is before createdAt",
    path: ["updatedAt"],
  });
export type ExchangeEnrolment = z.infer<typeof ExchangeEnrolmentSchema>;

export const CreditTransferStatusSchema = z.enum(["requested", "approved", "rejected"]);
export type CreditTransferStatus = z.infer<typeof CreditTransferStatusSchema>;

export const CreditTransferSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    learnerId: IdSchema,
    exchangeEnrolmentId: IdSchema.nullable(),
    externalInstitution: NameSchema,
    externalCourse: trimmed(120),
    externalCredits: CreditsSchema,
    mappedCourseId: IdSchema.nullable(),
    /** Set iff `approved`. */
    grantedCredits: CreditsSchema.nullable(),
    status: CreditTransferStatusSchema,
    decidedByStaffProfileId: IdSchema.nullable(),
    decidedAt: UtcDateTimeSchema.nullable(),
    /** Required when `rejected`. */
    reason: trimmed(300).nullable(),
    evidenceFileIds: z.array(FileIdSchema).min(1).max(5),
    createdAt: UtcDateTimeSchema,
  })
  .superRefine((t, ctx) => {
    if ((t.status === "approved") !== (t.grantedCredits !== null)) {
      issue(ctx, "grantedCredits", "grantedCredits is set iff approved");
    }
    if (t.status === "rejected" && t.reason === null) {
      issue(ctx, "reason", "A rejected transfer needs a reason");
    }
    checkDecided(ctx, t.status !== "requested", t);
  });
export type CreditTransfer = z.infer<typeof CreditTransferSchema>;

export const MobilityChecklistItemSchema = z.strictObject({
  document: trimmed(80),
  why: trimmed(300),
});
export type MobilityChecklistItem = z.infer<typeof MobilityChecklistItemSchema>;

export const MobilityChecklistDecisionSchema = z.enum(["pending", "accepted", "dismissed"]);
export type MobilityChecklistDecision = z.infer<typeof MobilityChecklistDecisionSchema>;

/**
 * AI document checklist for a learner going to (or coming from) a country. Built from the destination, visa kind and
 * programme only; it never reads a passport or visa number. A person accepts it before the learner sees it.
 */
export const MobilityChecklistSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    learnerId: IdSchema,
    destinationCountry: CountryCodeSchema,
    aiGenerated: z.literal(true),
    items: z.array(MobilityChecklistItemSchema).min(1).max(20),
    reasons: z.array(trimmed(300)).min(1).max(5),
    decision: MobilityChecklistDecisionSchema,
    decidedByStaffProfileId: IdSchema.nullable(),
    decidedAt: UtcDateTimeSchema.nullable(),
    createdAt: UtcDateTimeSchema,
  })
  .superRefine((c, ctx) => {
    if (!isUnique(c.items.map((item) => item.document))) {
      issue(ctx, "items", "Checklist documents must be unique");
    }
    checkDecided(ctx, c.decision !== "pending", c);
  });
export type MobilityChecklist = z.infer<typeof MobilityChecklistSchema>;

const nonempty = (value: object) => Object.keys(value).length > 0;
export const InternationalProfileInputSchema = InternationalProfileFields.omit({
  id: true,
  tenantId: true,
  passportFileIds: true,
  createdAt: true,
  updatedAt: true,
}).refine((p) => p.secondNationality !== p.nationality, {
  path: ["secondNationality"],
  message: "Nationalities must differ",
});
export type InternationalProfileInput = z.infer<typeof InternationalProfileInputSchema>;
export const InternationalProfilePatchSchema = InternationalProfileFields.omit({
  id: true,
  tenantId: true,
  learnerId: true,
  createdAt: true,
  updatedAt: true,
})
  .partial()
  .refine(nonempty);
export type InternationalProfilePatch = z.infer<typeof InternationalProfilePatchSchema>;
export const VisaRecordInputSchema = VisaRecordFields.omit({
  id: true,
  tenantId: true,
  fileIds: true,
  createdAt: true,
  updatedAt: true,
}).superRefine((v, ctx) => {
  const issued = v.status === "granted" || v.status === "expired";
  if (issued !== (v.issuedOn !== null) || issued !== (v.expiresOn !== null))
    issue(ctx, "issuedOn", "issuedOn and expiresOn are set iff granted or expired");
  if (v.issuedOn !== null && v.expiresOn !== null && v.expiresOn <= v.issuedOn)
    issue(ctx, "expiresOn", "expiresOn must be after issuedOn");
});
export type VisaRecordInput = z.infer<typeof VisaRecordInputSchema>;
export const VisaRecordPatchSchema = VisaRecordFields.pick({
  status: true,
  referenceLast4: true,
  issuedOn: true,
  expiresOn: true,
  conditions: true,
  fileIds: true,
})
  .partial()
  .refine(nonempty);
export type VisaRecordPatch = z.infer<typeof VisaRecordPatchSchema>;
export const ExchangeAgreementInputSchema = ExchangeAgreementFields.omit({
  id: true,
  tenantId: true,
  status: true,
  createdAt: true,
}).refine((a) => a.endsOn > a.startsOn, {
  path: ["endsOn"],
  message: "endsOn must be after startsOn",
});
export type ExchangeAgreementInput = z.infer<typeof ExchangeAgreementInputSchema>;
export const ExchangeAgreementPatchSchema = ExchangeAgreementFields.pick({
  status: true,
  seatsPerYear: true,
  endsOn: true,
})
  .partial()
  .refine(nonempty);
export type ExchangeAgreementPatch = z.infer<typeof ExchangeAgreementPatchSchema>;
export const ExchangeEnrolmentInputSchema = z.strictObject({
  agreementId: IdSchema,
  learnerId: IdSchema,
  direction: ExchangeDirectionSchema.exclude(["both"]),
  term: trimmed(40),
});
export type ExchangeEnrolmentInput = z.infer<typeof ExchangeEnrolmentInputSchema>;
export const ExchangeEnrolmentStatusInputSchema = z.strictObject({
  status: ExchangeEnrolmentStatusSchema,
});
export type ExchangeEnrolmentStatusInput = z.infer<typeof ExchangeEnrolmentStatusInputSchema>;
export const CreditTransferDecisionInputSchema = z
  .strictObject({
    decision: CreditTransferStatusSchema.exclude(["requested"]),
    grantedCredits: CreditsSchema.nullable().optional(),
    mappedCourseId: IdSchema.nullable(),
    reason: trimmed(300).nullable().optional(),
  })
  .superRefine((t, ctx) => {
    if ((t.decision === "approved") !== (t.grantedCredits != null))
      issue(ctx, "grantedCredits", "grantedCredits is set iff approved");
    if (t.decision === "rejected" && t.reason == null)
      issue(ctx, "reason", "A rejected transfer needs a reason");
  });
export type CreditTransferDecisionInput = z.infer<typeof CreditTransferDecisionInputSchema>;
export const MobilityChecklistDecisionInputSchema = z.strictObject({
  decision: MobilityChecklistDecisionSchema.exclude(["pending"]),
});
export type MobilityChecklistDecisionInput = z.infer<typeof MobilityChecklistDecisionInputSchema>;
