import { z } from "zod";
import {
  CurrencyCodeSchema,
  EmailSchema,
  IdSchema,
  IsoDateSchema,
  MinorUnitsSchema,
  NameSchema,
  UtcDateTimeSchema,
} from "./common";

const timestamps = { createdAt: UtcDateTimeSchema, updatedAt: UtcDateTimeSchema };

/** Normalize optional seconds and trailing fractional zeroes for exact UTC ordering. */
function utcSortKey(value: string): string {
  const [whole = "", fraction = ""] = value.slice(0, -1).split(".");
  return `${whole.padEnd(19, ":00")}.${fraction.replace(/0+$/, "")}`;
}

const isAtOrAfter = (value: string, earlier: string) => utcSortKey(value) >= utcSortKey(earlier);
const validTimestampOrder = ({ createdAt, updatedAt }: { createdAt: string; updatedAt: string }) =>
  isAtOrAfter(updatedAt, createdAt);
const timestampOrderIssue = { message: "updatedAt is before createdAt", path: ["updatedAt"] };

/** Opaque D126 file ids. Storage keys and signed URLs stay outside these records. */
const AidFileIdsSchema = z
  .array(IdSchema)
  .max(10)
  .refine((ids) => new Set(ids).size === ids.length, { message: "File ids must be unique" });

export const AidSponsorSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    name: NameSchema,
    kind: z.enum(["government", "csr", "ngo", "donor", "institution"]),
    externalRef: z.string().trim().min(1).max(100).nullable(),
    contactEmail: EmailSchema.nullable(),
    active: z.boolean(),
    ...timestamps,
  })
  .refine(validTimestampOrder, timestampOrderIssue);
export type AidSponsor = z.infer<typeof AidSponsorSchema>;

const AidRenewalCriteriaSchema = z.strictObject({
  minGpa: z
    .number()
    .min(0)
    .max(10)
    .refine((value) => Math.round(value * 100) / 100 === value, {
      message: "minGpa must have at most two decimal places",
    })
    .nullable(),
  minAttendancePercent: z.int().min(0).max(100).nullable(),
});

export const AidProgrammeSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    /** null scopes the programme to the whole tenant. */
    institutionId: IdSchema.nullable(),
    code: z.string().regex(/^[A-Z0-9-]{2,30}$/),
    name: NameSchema,
    /** null denotes institution funding. */
    sponsorId: IdSchema.nullable(),
    kind: z.enum(["merit", "need_based", "sports", "category", "other"]),
    currency: CurrencyCodeSchema,
    maxAwardAmount: MinorUnitsSchema.min(1),
    budgetAmount: MinorUnitsSchema.nullable(),
    opensOn: IsoDateSchema,
    closesOn: IsoDateSchema,
    meansTested: z.boolean(),
    renewal: AidRenewalCriteriaSchema.nullable(),
    active: z.boolean(),
    ...timestamps,
  })
  .refine((row) => row.closesOn >= row.opensOn, {
    message: "closesOn is before opensOn",
    path: ["closesOn"],
  })
  .refine((row) => row.budgetAmount === null || row.budgetAmount >= row.maxAwardAmount, {
    message: "budgetAmount is below maxAwardAmount",
    path: ["budgetAmount"],
  })
  .refine(validTimestampOrder, timestampOrderIssue);
export type AidProgramme = z.infer<typeof AidProgrammeSchema>;

export const AidApplicationSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    programmeId: IdSchema,
    learnerId: IdSchema,
    academicYearId: IdSchema,
    status: z.enum(["draft", "submitted", "under_review", "approved", "rejected", "withdrawn"]),
    /** Personal data sealed by the build and never logged (V-2, D140 rule 3). */
    statement: z.string().trim().max(4000).nullable(),
    documentFileIds: AidFileIdsSchema,
    submittedAt: UtcDateTimeSchema.nullable(),
    decidedByStaffProfileId: IdSchema.nullable(),
    decidedAt: UtcDateTimeSchema.nullable(),
    decisionNote: z.string().trim().min(1).max(500).nullable(),
    ...timestamps,
  })
  .superRefine((row, ctx) => {
    const isDecided = row.status === "approved" || row.status === "rejected";
    if ((row.status !== "draft") !== (row.submittedAt !== null)) {
      ctx.addIssue({
        code: "custom",
        message: "submittedAt is required for every non-draft status and forbidden for drafts",
        path: ["submittedAt"],
      });
    } else if (row.submittedAt !== null && !isAtOrAfter(row.submittedAt, row.createdAt)) {
      ctx.addIssue({
        code: "custom",
        message: "submittedAt is before createdAt",
        path: ["submittedAt"],
      });
    }
    if (isDecided !== (row.decidedByStaffProfileId !== null)) {
      ctx.addIssue({
        code: "custom",
        message: "decidedByStaffProfileId must be set only for approved and rejected applications",
        path: ["decidedByStaffProfileId"],
      });
    }
    if (isDecided !== (row.decidedAt !== null)) {
      ctx.addIssue({
        code: "custom",
        message: "decidedAt must be set only for approved and rejected applications",
        path: ["decidedAt"],
      });
    } else if (
      row.decidedAt !== null &&
      row.submittedAt !== null &&
      !isAtOrAfter(row.decidedAt, row.submittedAt)
    ) {
      ctx.addIssue({
        code: "custom",
        message: "decidedAt is before submittedAt",
        path: ["decidedAt"],
      });
    }
    if (row.status === "rejected" && row.decisionNote === null) {
      ctx.addIssue({
        code: "custom",
        message: "Rejected applications require a decision note",
        path: ["decisionNote"],
      });
    }
  })
  .refine(validTimestampOrder, timestampOrderIssue);
export type AidApplication = z.infer<typeof AidApplicationSchema>;

/** Means tests carry no tax, identity or bank numbers (D140 rule 3). */
export const AidMeansTestSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    applicationId: IdSchema,
    currency: CurrencyCodeSchema,
    householdSize: z.int().min(1).max(30),
    /** Sealed personal data, visible only to aid officers. Null when the sealed value is unreadable. */
    annualHouseholdIncome: MinorUnitsSchema.min(0).nullable(),
    dependants: z.int().min(0).max(29),
    incomeBand: z.enum(["low", "lower_middle", "middle", "upper"]),
    evidenceFileIds: AidFileIdsSchema,
    assessedByStaffProfileId: IdSchema,
    assessedAt: UtcDateTimeSchema,
    ...timestamps,
  })
  .refine((row) => row.dependants < row.householdSize, {
    message: "dependants must be fewer than householdSize",
    path: ["dependants"],
  })
  .refine((row) => isAtOrAfter(row.assessedAt, row.createdAt), {
    message: "assessedAt is before createdAt",
    path: ["assessedAt"],
  })
  .refine(validTimestampOrder, timestampOrderIssue);
export type AidMeansTest = z.infer<typeof AidMeansTestSchema>;

/** Input for starting a draft aid application (M87, NEX-428). */
export const AidApplicationInputSchema = z.strictObject({
  clientId: z.uuid(),
  programmeId: IdSchema,
  learnerId: IdSchema,
  academicYearId: IdSchema,
  /** Personal data sealed by the build and never logged or queued offline (V-2, D140 rule 3). */
  statement: z.string().trim().min(1).max(4000).nullable(),
  documentFileIds: AidFileIdsSchema,
});
export type AidApplicationInput = z.infer<typeof AidApplicationInputSchema>;

/** Input for approving or rejecting an under-review aid application (M87, NEX-428). */
export const AidApplicationDecisionInputSchema = z
  .strictObject({
    decision: z.enum(["approved", "rejected"]),
    note: z.string().trim().min(1).max(500).nullable(),
  })
  .refine((input) => input.decision !== "rejected" || input.note !== null, {
    message: "Rejected applications require a decision note",
    path: ["note"],
  });
export type AidApplicationDecisionInput = z.infer<typeof AidApplicationDecisionInputSchema>;

/** Input for accepting or rejecting an AI eligibility match suggestion (M87, A-4, NEX-428). */
export const AidMatchDecisionInputSchema = z.strictObject({
  decision: z.enum(["accepted", "rejected"]),
});
export type AidMatchDecisionInput = z.infer<typeof AidMatchDecisionInputSchema>;
