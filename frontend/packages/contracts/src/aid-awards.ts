import { z } from "zod";
import {
  CurrencyCodeSchema,
  IdSchema,
  IsoDateSchema,
  MinorUnitsSchema,
  UtcDateTimeSchema,
} from "./common";

const timestamps = { createdAt: UtcDateTimeSchema, updatedAt: UtcDateTimeSchema };

function instantAtOrAfter(later: string, earlier: string) {
  // Compare UTC timestamps without truncating fractional seconds to milliseconds.
  const [laterTime = "", laterFraction = ""] = later.slice(0, -1).split(".");
  const [earlierTime = "", earlierFraction = ""] = earlier.slice(0, -1).split(".");
  if (laterTime !== earlierTime) return laterTime > earlierTime;

  const precision = Math.max(laterFraction.length, earlierFraction.length);
  return laterFraction.padEnd(precision, "0") >= earlierFraction.padEnd(precision, "0");
}

function timestampsInOrder({ createdAt, updatedAt }: { createdAt: string; updatedAt: string }) {
  return instantAtOrAfter(updatedAt, createdAt);
}

const timestampIssue = { message: "updatedAt is before createdAt", path: ["updatedAt"] };

/**
 * Aid award following an approved application.
 * The server posts an active award to M18 as a `scholarship` concession / award credit;
 * the contract never edits an invoice.
 */
export const AidAwardSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    programmeId: IdSchema,
    applicationId: IdSchema,
    learnerId: IdSchema,
    academicYearId: IdSchema,
    currency: CurrencyCodeSchema,
    amount: MinorUnitsSchema.min(1),
    status: z.enum(["offered", "accepted", "declined", "active", "suspended", "ended"]),
    offeredByStaffProfileId: IdSchema,
    offeredAt: UtcDateTimeSchema,
    respondedAt: UtcDateTimeSchema.nullable(),
    /** Opaque D126 file id. */
    awardLetterFileId: IdSchema.nullable(),
    endReason: z.string().trim().min(1).max(300).nullable(),
    ...timestamps,
  })
  .refine((a) => (a.respondedAt !== null) === (a.status !== "offered"), {
    message: "respondedAt is required for every status except offered",
    path: ["respondedAt"],
  })
  .refine((a) => a.respondedAt === null || instantAtOrAfter(a.respondedAt, a.offeredAt), {
    message: "respondedAt is before offeredAt",
    path: ["respondedAt"],
  })
  .refine((a) => (a.endReason !== null) === (a.status === "suspended" || a.status === "ended"), {
    message: "endReason must be set exactly when suspended or ended",
    path: ["endReason"],
  })
  .refine(timestampsInOrder, timestampIssue);
export type AidAward = z.infer<typeof AidAwardSchema>;

/**
 * Yearly renewal check for an aid award.
 * A `not_met` result never ends an award by itself — a person changes the award.
 */
export const AidRenewalCheckSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    awardId: IdSchema,
    academicYearId: IdSchema,
    gpa: z
      .number()
      .min(0)
      .max(10)
      .refine((value) => Math.round(value * 100) / 100 === value, {
        message: "gpa must have at most two decimal places",
      })
      .nullable(),
    attendancePercent: z.int().min(0).max(100).nullable(),
    result: z.enum(["pending", "met", "not_met", "waived"]),
    decidedByStaffProfileId: IdSchema.nullable(),
    decidedAt: UtcDateTimeSchema.nullable(),
    note: z.string().trim().min(1).max(500).nullable(),
    ...timestamps,
  })
  .refine((r) => (r.decidedByStaffProfileId !== null) === (r.result !== "pending"), {
    message: "decidedByStaffProfileId is required for every result except pending",
    path: ["decidedByStaffProfileId"],
  })
  .refine((r) => (r.decidedAt !== null) === (r.result !== "pending"), {
    message: "decidedAt is required for every result except pending",
    path: ["decidedAt"],
  })
  .refine((r) => (r.result !== "not_met" && r.result !== "waived") || r.note !== null, {
    message: "note is required when result is not_met or waived",
    path: ["note"],
  })
  .refine(timestampsInOrder, timestampIssue);
export type AidRenewalCheck = z.infer<typeof AidRenewalCheckSchema>;

/** Aid disbursement; never carries bank account, IFSC or tax numbers (D140 rule 3). */
export const AidDisbursementSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    awardId: IdSchema,
    currency: CurrencyCodeSchema,
    amount: MinorUnitsSchema.min(1),
    method: z.enum(["fee_credit", "bank_transfer", "cheque"]),
    feeInvoiceId: IdSchema.nullable(),
    status: z.enum(["scheduled", "posted", "reversed"]),
    scheduledOn: IsoDateSchema,
    postedAt: UtcDateTimeSchema.nullable(),
    reversalReason: z.string().trim().min(1).max(300).nullable(),
    ...timestamps,
  })
  .refine((d) => (d.feeInvoiceId !== null) === (d.method === "fee_credit"), {
    message: "feeInvoiceId must be set exactly for fee_credit disbursements",
    path: ["feeInvoiceId"],
  })
  .refine((d) => (d.postedAt !== null) === (d.status === "posted" || d.status === "reversed"), {
    message: "postedAt must be set exactly when posted or reversed",
    path: ["postedAt"],
  })
  .refine((d) => (d.reversalReason !== null) === (d.status === "reversed"), {
    message: "reversalReason must be set exactly when reversed",
    path: ["reversalReason"],
  })
  .refine(timestampsInOrder, timestampIssue);
export type AidDisbursement = z.infer<typeof AidDisbursementSchema>;

/** Sponsor summary report. Totals only — no learner names or ids reach a sponsor. */
export const AidSponsorReportSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    sponsorId: IdSchema,
    periodStart: IsoDateSchema,
    periodEnd: IsoDateSchema,
    currency: CurrencyCodeSchema,
    awardCount: z.int().min(0),
    disbursedAmount: MinorUnitsSchema.min(0),
    status: z.enum(["draft", "shared"]),
    /** Opaque D126 file id. */
    fileId: IdSchema.nullable(),
    sharedByStaffProfileId: IdSchema.nullable(),
    sharedAt: UtcDateTimeSchema.nullable(),
    ...timestamps,
  })
  .refine((r) => r.periodEnd >= r.periodStart, {
    message: "periodEnd is before periodStart",
    path: ["periodEnd"],
  })
  .refine((r) => (r.fileId !== null) === (r.status === "shared"), {
    message: "fileId must be set exactly when shared",
    path: ["fileId"],
  })
  .refine((r) => (r.sharedByStaffProfileId !== null) === (r.status === "shared"), {
    message: "sharedByStaffProfileId must be set exactly when shared",
    path: ["sharedByStaffProfileId"],
  })
  .refine((r) => (r.sharedAt !== null) === (r.status === "shared"), {
    message: "sharedAt must be set exactly when shared",
    path: ["sharedAt"],
  })
  .refine(timestampsInOrder, timestampIssue);
export type AidSponsorReport = z.infer<typeof AidSponsorReportSchema>;

/**
 * AI eligibility match suggestion (A-4): a person decides.
 * A suggestion never creates or changes an award; reasons never name protected traits (D140 rule 2).
 */
export const AidEligibilityMatchSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    applicationId: IdSchema,
    aiGenerated: z.literal(true),
    suggestedProgrammeIds: z
      .array(IdSchema)
      .min(1)
      .max(5)
      .refine((ids) => new Set(ids).size === ids.length, {
        message: "suggestedProgrammeIds must be unique",
      }),
    /** Sealed by the build (D185); null when the sealed value is unreadable. */
    reasons: z.array(z.string().trim().min(1).max(300)).min(1).max(5).nullable(),
    createdAt: UtcDateTimeSchema,
    decision: z.enum(["pending", "accepted", "rejected"]),
    decidedByStaffProfileId: IdSchema.nullable(),
    decidedAt: UtcDateTimeSchema.nullable(),
  })
  .refine((m) => (m.decidedByStaffProfileId !== null) === (m.decision !== "pending"), {
    message: "decidedByStaffProfileId is required for every decision except pending",
    path: ["decidedByStaffProfileId"],
  })
  .refine((m) => (m.decidedAt !== null) === (m.decision !== "pending"), {
    message: "decidedAt is required for every decision except pending",
    path: ["decidedAt"],
  })
  .refine((m) => m.decidedAt === null || instantAtOrAfter(m.decidedAt, m.createdAt), {
    message: "decidedAt is before createdAt",
    path: ["decidedAt"],
  });
export type AidEligibilityMatch = z.infer<typeof AidEligibilityMatchSchema>;
