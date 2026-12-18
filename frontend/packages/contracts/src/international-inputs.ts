import { z } from "zod";
import { IdSchema, UtcDateTimeSchema } from "./common";
import { FileIdSchema, HealthFileUploadRequestSchema } from "./health";
import { SignedUploadFormSchema } from "./portfolios";
import {
  CreditTransferSchema,
  CreditTransferStatusSchema,
  ExchangeAgreementSchema,
  ExchangeDirectionSchema,
  ExchangeEnrolmentStatusSchema,
  InternationalProfileSchema,
  MobilityChecklistDecisionSchema,
  VisaRecordSchema,
} from "./international";

/** M69 write inputs (NEX-596, D197): stored schemas minus server-set fields; last 4 only (D192 rule 5). */

const issue = (ctx: z.RefinementCtx, path: string, message: string) =>
  ctx.addIssue({ code: "custom", path: [path], message });
const nonempty = (value: object) => Object.keys(value).length > 0;
export const InternationalProfileInputSchema = z
  .strictObject(InternationalProfileSchema.shape)
  .omit({
    id: true,
    tenantId: true,
    passportFileIds: true,
    createdAt: true,
    updatedAt: true,
  })
  .refine((p) => p.secondNationality !== p.nationality, {
    path: ["secondNationality"],
    message: "Nationalities must differ",
  });
export type InternationalProfileInput = z.infer<typeof InternationalProfileInputSchema>;
export const InternationalProfilePatchSchema = z
  .strictObject(InternationalProfileSchema.shape)
  .omit({
    id: true,
    tenantId: true,
    learnerId: true,
    createdAt: true,
    updatedAt: true,
  })
  .partial()
  .refine(nonempty);
export type InternationalProfilePatch = z.infer<typeof InternationalProfilePatchSchema>;
export const VisaRecordInputSchema = z
  .strictObject(VisaRecordSchema.shape)
  .omit({
    id: true,
    tenantId: true,
    fileIds: true,
    createdAt: true,
    updatedAt: true,
  })
  .superRefine((v, ctx) => {
    const issued = v.status === "granted" || v.status === "expired";
    if (issued !== (v.issuedOn !== null) || issued !== (v.expiresOn !== null))
      issue(ctx, "issuedOn", "issuedOn and expiresOn are set iff granted or expired");
    if (v.issuedOn !== null && v.expiresOn !== null && v.expiresOn <= v.issuedOn)
      issue(ctx, "expiresOn", "expiresOn must be after issuedOn");
  });
export type VisaRecordInput = z.infer<typeof VisaRecordInputSchema>;
export const VisaRecordPatchSchema = z
  .strictObject(VisaRecordSchema.shape)
  .pick({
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
export const ExchangeAgreementInputSchema = z
  .strictObject(ExchangeAgreementSchema.shape)
  .omit({
    id: true,
    tenantId: true,
    status: true,
    createdAt: true,
  })
  .refine((a) => a.endsOn > a.startsOn, {
    path: ["endsOn"],
    message: "endsOn must be after startsOn",
  });
export type ExchangeAgreementInput = z.infer<typeof ExchangeAgreementInputSchema>;
export const ExchangeAgreementPatchSchema = z
  .strictObject(ExchangeAgreementSchema.shape)
  .pick({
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
  term: z.string().trim().min(1).max(40),
});
export type ExchangeEnrolmentInput = z.infer<typeof ExchangeEnrolmentInputSchema>;
export const ExchangeEnrolmentStatusInputSchema = z.strictObject({
  status: ExchangeEnrolmentStatusSchema,
});
export type ExchangeEnrolmentStatusInput = z.infer<typeof ExchangeEnrolmentStatusInputSchema>;
export const CreditTransferDecisionInputSchema = z
  .strictObject({
    decision: CreditTransferStatusSchema.exclude(["requested"]),
    grantedCredits: CreditTransferSchema.shape.grantedCredits.optional(),
    mappedCourseId: IdSchema.nullable(),
    reason: z.string().trim().min(1).max(300).nullable().optional(),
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

export const InternationalFilePurposeSchema = z.enum(["passport", "visa", "transfer_evidence"]);
export type InternationalFilePurpose = z.infer<typeof InternationalFilePurposeSchema>;

const internationalFileFields = {
  purpose: InternationalFilePurposeSchema,
  learnerId: InternationalProfileSchema.shape.learnerId,
  contentType: HealthFileUploadRequestSchema.shape.contentType,
  sizeBytes: HealthFileUploadRequestSchema.shape.sizeBytes,
};

export const InternationalFileUploadRequestSchema = z.strictObject({
  ...internationalFileFields,
  sha256: HealthFileUploadRequestSchema.shape.sha256,
});
export type InternationalFileUploadRequest = z.infer<typeof InternationalFileUploadRequestSchema>;

export const InternationalFileUploadSchema = z.strictObject({
  fileId: FileIdSchema,
  upload: SignedUploadFormSchema,
});
export type InternationalFileUpload = z.infer<typeof InternationalFileUploadSchema>;

export const InternationalFileSchema = z.strictObject({
  id: FileIdSchema,
  tenantId: InternationalProfileSchema.shape.tenantId,
  ...internationalFileFields,
  uploadedByStaffProfileId: IdSchema,
  completedAt: UtcDateTimeSchema,
});
export type InternationalFile = z.infer<typeof InternationalFileSchema>;

export const CreditTransferRequestInputSchema = z
  .strictObject(CreditTransferSchema.shape)
  .pick({
    learnerId: true,
    exchangeEnrolmentId: true,
    externalInstitution: true,
    externalCourse: true,
    externalCredits: true,
    mappedCourseId: true,
    evidenceFileIds: true,
  })
  .refine((row) => new Set(row.evidenceFileIds).size === row.evidenceFileIds.length, {
    path: ["evidenceFileIds"],
    message: "Evidence files must be unique",
  });
export type CreditTransferRequestInput = z.infer<typeof CreditTransferRequestInputSchema>;
