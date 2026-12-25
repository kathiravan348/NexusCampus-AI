import { z } from "zod";
import { IdSchema, IsoDateSchema, UtcDateTimeSchema } from "./common";

export const ReportCardStatusSchema = z.enum([
  "draft",
  "approved",
  "published",
  "withdrawn",
  "superseded",
]);
export type ReportCardStatus = z.infer<typeof ReportCardStatusSchema>;

export const ReportCardStatusInputSchema = z.strictObject({
  /** `draft` sends an approved card back. */
  status: z.enum(["draft", "approved", "published", "withdrawn"]),
});
export type ReportCardStatusInput = z.infer<typeof ReportCardStatusInputSchema>;

const ReportCardLineSchema = z.strictObject({
  subjectId: IdSchema,
  grade: z.string().trim().min(1).max(8),
  marksPercent: z.number().min(0).max(100).nullable(),
  /** Personal data (V-7). */
  remark: z.string().max(300).nullable(),
});

export const ReportCardSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    learnerId: IdSchema,
    academicYearId: IdSchema,
    /** Null: the whole year. */
    periodId: IdSchema.nullable(),
    /** The class it was made for; null for older cards. */
    classGroupId: IdSchema.nullable(),
    /** The published card it replaces. */
    replacesId: IdSchema.nullable(),
    templateId: IdSchema,
    lines: z.array(ReportCardLineSchema).min(1).max(60),
    /** Personal data (V-7). */
    overallRemark: z.string().max(1000).nullable(),
    status: ReportCardStatusSchema,
    publishedAt: UtcDateTimeSchema.nullable(),
    createdAt: UtcDateTimeSchema,
    updatedAt: UtcDateTimeSchema,
  })
  .refine((report) => (report.status === "published") === (report.publishedAt !== null), {
    message: "publishedAt is set exactly when status is published",
    path: ["publishedAt"],
  })
  .refine((report) => Date.parse(report.updatedAt) >= Date.parse(report.createdAt), {
    message: "updatedAt is before createdAt",
    path: ["updatedAt"],
  });
export type ReportCard = z.infer<typeof ReportCardSchema>;

/* Making, replacing and printing report cards (NEX-813, D322). */

export const ReportCardsInputSchema = z.strictObject({
  classGroupId: IdSchema,
  /** A term of the class's academic year; null for the whole year. */
  periodId: IdSchema.nullable(),
  gradingSchemeId: IdSchema,
});
export type ReportCardsInput = z.infer<typeof ReportCardsInputSchema>;
export const ReportCardsMakeInputSchema = ReportCardsInputSchema.extend({
  learnerIds: z.array(IdSchema).min(1).max(300),
});
export type ReportCardsMakeInput = z.infer<typeof ReportCardsMakeInputSchema>;
export const ReportCardsStatusInputSchema = ReportCardStatusInputSchema.extend({
  cardIds: z.array(IdSchema).min(1).max(300),
});
export type ReportCardsStatusInput = z.infer<typeof ReportCardsStatusInputSchema>;
export const ReportCardsMadeSchema = z.strictObject({ made: z.int().nonnegative() });

const CardGradeSchema = z.strictObject({
  grade: z.string(),
  marksPercent: z.number().nullable(),
});
export const ReportCardCheckSchema = z.strictObject({
  /** Assessments of the term whose marks are not closed; cards wait for them. */
  openAssessments: z.int().nonnegative(),
  rows: z.array(
    z.strictObject({
      learnerId: IdSchema,
      /** `waiting`: a paper has no mark yet; `replace`: the published card is out of date. */
      state: z.enum(["new", "update", "replace", "same", "waiting"]),
      changes: z.array(
        z.strictObject({
          subjectId: IdSchema,
          before: CardGradeSchema.nullable(),
          after: CardGradeSchema.nullable(),
        }),
      ),
    }),
  ),
});
export type ReportCardCheck = z.infer<typeof ReportCardCheckSchema>;

export const ReportCardRemarksInputSchema = z.strictObject({
  lines: z
    .array(z.strictObject({ subjectId: IdSchema, remark: z.string().trim().max(300).nullable() }))
    .max(60),
  overallRemark: z.string().trim().max(1000).nullable(),
});
export type ReportCardRemarksInput = z.infer<typeof ReportCardRemarksInputSchema>;

/** Chosen cards, or the transcript of one learner: its published cards without remarks. */
export const ReportCardPrintInputSchema = z
  .strictObject({
    output: z.enum(["print", "xlsx"]),
    cardIds: z.array(IdSchema).min(1).max(100).nullable(),
    learnerId: IdSchema.nullable(),
  })
  .refine((input) => (input.cardIds === null) !== (input.learnerId === null), {
    message: "Choose cards or one learner",
    path: ["cardIds"],
  });
export type ReportCardPrintInput = z.infer<typeof ReportCardPrintInputSchema>;

/** Names, grades and remarks (V-7). Not kept on the device. */
export const ReportCardPrintSchema = z.strictObject({
  cards: z.array(
    z.strictObject({
      id: IdSchema,
      learnerName: z.string(),
      learnerNumber: z.string(),
      className: z.string().nullable(),
      academicYear: z.string(),
      periodName: z.string().nullable(),
      status: z.enum(["approved", "published"]),
      publishedAt: UtcDateTimeSchema.nullable(),
      lines: z.array(
        z.strictObject({
          subjectName: z.string(),
          grade: z.string(),
          marksPercent: z.number().nullable(),
          remark: z.string().nullable(),
        }),
      ),
      overallRemark: z.string().nullable(),
    }),
  ),
});
export type ReportCardPrint = z.infer<typeof ReportCardPrintSchema>;

export const IssuedDocumentKindSchema = z.enum([
  "bonafide",
  "transfer",
  "completion",
  "character",
  "transcript",
  "letter",
  "other",
  "study",
  "fee",
]);
export type IssuedDocumentKind = z.infer<typeof IssuedDocumentKindSchema>;

export const SignatureMethodSchema = z.enum(["drawn", "digital_certificate", "otp"]);
export type SignatureMethod = z.infer<typeof SignatureMethodSchema>;

const DocumentSignatureSchema = z.strictObject({
  staffProfileId: IdSchema,
  signedAt: UtcDateTimeSchema,
  method: SignatureMethodSchema,
});

const RevocationReasonSchema = z.string().trim().min(1).max(300);

export const IssuedDocumentRevokeInputSchema = z.strictObject({ reason: RevocationReasonSchema });
export type IssuedDocumentRevokeInput = z.infer<typeof IssuedDocumentRevokeInputSchema>;

/**
 * The public verification page shows only kind, number, issue date and validity (V-7).
 * Personal data is never displayed there.
 */
const IssuedDocumentBaseSchema = z.strictObject({
  id: IdSchema,
  tenantId: IdSchema,
  /** Null for staff letters. */
  learnerId: IdSchema.nullable(),
  kind: IssuedDocumentKindSchema,
  number: z.string().trim().min(1).max(40),
  templateId: IdSchema,
  issuedOn: IsoDateSchema,
  signatures: z.array(DocumentSignatureSchema).max(5),
  verificationCode: z.string().regex(/^[A-Z0-9]{10,16}$/),
  revoked: z.boolean(),
  /** Internal only; never shown on the public verification page (V-7). */
  revokedReason: RevocationReasonSchema.nullable(),
});

export const IssuedDocumentSchema = IssuedDocumentBaseSchema.refine(
  (document) => document.revoked === (document.revokedReason !== null),
  { message: "revokedReason is set exactly when revoked is true", path: ["revokedReason"] },
);
export type IssuedDocument = z.infer<typeof IssuedDocumentSchema>;

export const IssuedDocumentReadSchema = IssuedDocumentBaseSchema.refine(
  (document) => document.revokedReason === null || document.revoked,
  { message: "A reason requires a revoked document", path: ["revokedReason"] },
);
export type IssuedDocumentRead = z.infer<typeof IssuedDocumentReadSchema>;

/** `templateId` of certificates made by the platform; only these can be printed (NEX-814). */
export const CERTIFICATE_TEMPLATE = "nexus-certificate";
export const CertificateKindSchema = z.enum([
  "bonafide",
  "study",
  "character",
  "transfer",
  "completion",
  "fee",
]);
export type CertificateKind = z.infer<typeof CertificateKindSchema>;

const CertificateWordsSchema = z.string().trim().min(1).max(300).nullable();
export const CertificateInputSchema = z
  .strictObject({
    learnerId: IdSchema,
    kind: CertificateKindSchema,
    academicYearId: IdSchema,
    purpose: CertificateWordsSchema,
    /** Only, and always, for character and transfer certificates. */
    conduct: CertificateWordsSchema,
    /** Only, and always, for transfer certificates. */
    reason: CertificateWordsSchema,
  })
  .refine((input) => (input.conduct !== null) === ["character", "transfer"].includes(input.kind), {
    message: "Conduct belongs to character and transfer certificates",
    path: ["conduct"],
  })
  .refine((input) => (input.reason !== null) === (input.kind === "transfer"), {
    message: "A reason belongs to transfer certificates",
    path: ["reason"],
  });
export type CertificateInput = z.infer<typeof CertificateInputSchema>;

/** The facts of the issue day (V-7), stored with the document (D323). */
export const CertificateContentSchema = z.strictObject({
  institutionName: z.string(),
  campusName: z.string().nullable(),
  address: z.array(z.string()),
  learnerName: z.string(),
  learnerNumber: z.string(),
  className: z.string(),
  academicYear: z.string(),
  admittedOn: IsoDateSchema,
  leftOn: IsoDateSchema.nullable(),
  /** Only on a transfer certificate. */
  dateOfBirth: IsoDateSchema.nullable(),
  purpose: z.string().nullable(),
  conduct: z.string().nullable(),
  reason: z.string().nullable(),
  /** Only on a fee certificate: paid for the year less refunds, in minor units. */
  paid: z.array(
    z.strictObject({ currency: z.string().regex(/^[A-Z]{3}$/), amount: z.int().nonnegative() }),
  ),
});
export type CertificateContent = z.infer<typeof CertificateContentSchema>;

export const DocumentPrintInputSchema = z.strictObject({ documentId: IdSchema });
/** Not kept on the device. */
export const DocumentPrintSchema = z.strictObject({
  id: IdSchema,
  kind: CertificateKindSchema,
  number: z.string(),
  issuedOn: IsoDateSchema,
  verificationCode: z.string(),
  content: CertificateContentSchema,
});
export type DocumentPrint = z.infer<typeof DocumentPrintSchema>;

export const IdCardPrintInputSchema = z
  .strictObject({
    kind: z.enum(["learner", "staff"]),
    ids: z.array(IdSchema).min(1).max(100).nullable(),
    /** All learners who are in this class now, in place of `ids`. */
    classGroupId: IdSchema.nullable(),
  })
  .refine(
    (input) =>
      (input.ids === null) !== (input.classGroupId === null) &&
      (input.classGroupId === null || input.kind === "learner"),
    { message: "Choose people, or one class of learners", path: ["ids"] },
  );
export type IdCardPrintInput = z.infer<typeof IdCardPrintInputSchema>;

/** Only what a card needs: no birth date, address, health or guardian data (V-7). */
export const IdCardPrintSchema = z.strictObject({
  cards: z.array(
    z.strictObject({
      id: IdSchema,
      name: z.string(),
      number: z.string().nullable(),
      /** Class of a learner, position of a member of staff. */
      detail: z.string().nullable(),
      institutionName: z.string(),
      campusName: z.string().nullable(),
      validUntil: IsoDateSchema.nullable(),
    }),
  ),
});
export type IdCardPrint = z.infer<typeof IdCardPrintSchema>;
