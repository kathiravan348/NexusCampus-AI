import { z } from "zod";
import {
  CountryCodeSchema,
  CurrencyCodeSchema,
  IdSchema,
  IsoDateSchema,
  MinorUnitsSchema,
  UtcDateTimeSchema,
} from "./common";
import { PayslipSchema } from "./payroll";

const PayrollOutputKeySchema = z.string().regex(/^[a-z][a-z0-9_]{1,31}$/);
const PayrollFileIdSchema = PayslipSchema.shape.file.unwrap();

const timestamps = {
  createdAt: UtcDateTimeSchema,
  updatedAt: UtcDateTimeSchema,
};

function sortableInstant(value: string) {
  // Compare UTC timestamps without truncating sub-millisecond precision.
  const [time = "", fraction = ""] = value.slice(0, -1).split(".");
  return `${time}.${fraction.replace(/0+$/, "")}`;
}

function timestampsInOrder({ createdAt, updatedAt }: { createdAt: string; updatedAt: string }) {
  return sortableInstant(updatedAt) >= sortableInstant(createdAt);
}

const timestampIssue = {
  message: "updatedAt is before createdAt",
  path: ["updatedAt"],
};

const StatutoryFilingStatusSchema = z.enum([
  "draft",
  "generated",
  "submitted",
  "accepted",
  "rejected",
]);

function hasBeenSubmitted(status: z.infer<typeof StatutoryFilingStatusSchema>) {
  return status === "submitted" || status === "accepted" || status === "rejected";
}

/**
 * Produced for a person to download and submit on the statutory portal.
 * The filing is immutable after submission (D140 rules 1 and 5).
 */
export const StatutoryFilingSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    institutionId: IdSchema,
    countryCode: CountryCodeSchema,
    kind: PayrollOutputKeySchema,
    rulePackId: IdSchema,
    periodStart: IsoDateSchema,
    periodEnd: IsoDateSchema,
    payRunIds: z
      .array(IdSchema)
      .min(1)
      .max(12)
      .refine((ids) => new Set(ids).size === ids.length, {
        message: "payRunIds must be unique",
      }),
    status: StatutoryFilingStatusSchema,
    file: PayrollFileIdSchema.nullable(),
    submittedByStaffProfileId: IdSchema.nullable(),
    submittedAt: UtcDateTimeSchema.nullable(),
    externalReference: z.string().trim().min(1).max(100).nullable(),
    rejectionNote: z.string().trim().min(1).max(500).nullable(),
    ...timestamps,
  })
  .refine((filing) => filing.periodEnd >= filing.periodStart, {
    message: "periodEnd is before periodStart",
    path: ["periodEnd"],
  })
  .refine((filing) => (filing.file !== null) === (filing.status !== "draft"), {
    message: "file is set iff the filing is past draft",
    path: ["file"],
  })
  .refine(
    ({ status, submittedByStaffProfileId }) =>
      (submittedByStaffProfileId !== null) === hasBeenSubmitted(status),
    {
      message: "submittedByStaffProfileId is set iff the filing has been submitted",
      path: ["submittedByStaffProfileId"],
    },
  )
  .refine((filing) => (filing.submittedAt !== null) === hasBeenSubmitted(filing.status), {
    message: "submittedAt is set iff the filing has been submitted",
    path: ["submittedAt"],
  })
  .refine((filing) => filing.externalReference === null || hasBeenSubmitted(filing.status), {
    message: "externalReference requires a submitted filing",
    path: ["externalReference"],
  })
  .refine((filing) => (filing.rejectionNote !== null) === (filing.status === "rejected"), {
    message: "rejectionNote is set iff the filing was rejected",
    path: ["rejectionNote"],
  })
  .refine(timestampsInOrder, timestampIssue);
export type StatutoryFiling = z.infer<typeof StatutoryFilingSchema>;

const BankPaymentFileStatusSchema = z.enum([
  "generated",
  "downloaded",
  "confirmed_paid",
  "cancelled",
]);

function hasDownloadDetails(status: z.infer<typeof BankPaymentFileStatusSchema>) {
  return status === "downloaded" || status === "confirmed_paid";
}

/** Provider-neutral metadata for a payment file that a person downloads and submits to the bank. */
export const BankPaymentFileSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    payRunId: IdSchema,
    providerKey: PayrollOutputKeySchema,
    format: z.enum(["csv", "fixed_width", "xml"]),
    currency: CurrencyCodeSchema,
    lineCount: z.int().min(1).max(100_000),
    totalAmount: MinorUnitsSchema.min(1),
    sha256: z.string().regex(/^[a-f0-9]{64}$/),
    file: PayrollFileIdSchema,
    status: BankPaymentFileStatusSchema,
    downloadedByStaffProfileId: IdSchema.nullable(),
    downloadedAt: UtcDateTimeSchema.nullable(),
    ...timestamps,
  })
  .refine(
    ({ status, downloadedByStaffProfileId }) =>
      (downloadedByStaffProfileId !== null) === hasDownloadDetails(status),
    {
      message: "downloadedByStaffProfileId is set iff status is downloaded or confirmed_paid",
      path: ["downloadedByStaffProfileId"],
    },
  )
  .refine((payment) => (payment.downloadedAt !== null) === hasDownloadDetails(payment.status), {
    message: "downloadedAt is set iff status is downloaded or confirmed_paid",
    path: ["downloadedAt"],
  })
  .refine(timestampsInOrder, timestampIssue);
export type BankPaymentFile = z.infer<typeof BankPaymentFileSchema>;

const PayrollAnomalyReasonSchema = z.strictObject({
  field: z.string().trim().min(1).max(100),
  detail: z.string().trim().min(1).max(300),
});

/**
 * A flag never changes pay or blocks a run by itself.
 * Reasons name fields and must never disclose other staff members' salary figures (V-2).
 */
export const PayrollAnomalyFlagSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    payRunId: IdSchema,
    payslipId: IdSchema.nullable(),
    aiGenerated: z.literal(true),
    kind: z.enum([
      "pay_jump",
      "negative_net_risk",
      "duplicate_payee",
      "missing_component",
      "statutory_mismatch",
      "other",
    ]),
    severity: z.enum(["info", "warning", "critical"]),
    reasons: z.array(PayrollAnomalyReasonSchema).min(1).max(6),
    createdAt: UtcDateTimeSchema,
    resolution: z.enum(["open", "confirmed_issue", "dismissed"]),
    resolvedByStaffProfileId: IdSchema.nullable(),
    resolvedAt: UtcDateTimeSchema.nullable(),
    resolutionNote: z.string().trim().max(500).nullable(),
  })
  .refine((flag) => (flag.resolvedByStaffProfileId !== null) === (flag.resolution !== "open"), {
    message: "resolvedByStaffProfileId is set iff the flag is resolved",
    path: ["resolvedByStaffProfileId"],
  })
  .refine((flag) => (flag.resolvedAt !== null) === (flag.resolution !== "open"), {
    message: "resolvedAt is set iff the flag is resolved",
    path: ["resolvedAt"],
  })
  .refine(
    ({ createdAt, resolvedAt }) =>
      resolvedAt === null || sortableInstant(resolvedAt) >= sortableInstant(createdAt),
    { message: "resolvedAt is before createdAt", path: ["resolvedAt"] },
  )
  .refine((flag) => flag.resolution !== "dismissed" || Boolean(flag.resolutionNote), {
    message: "resolutionNote is required when the flag is dismissed",
    path: ["resolutionNote"],
  });
export type PayrollAnomalyFlag = z.infer<typeof PayrollAnomalyFlagSchema>;

export const AnomalyFlagDecisionInputSchema = z
  .strictObject({
    resolution: z.enum(["confirmed_issue", "dismissed"]),
    /** Payroll review note. Never log it (V-2, V-7). */
    note: z.string().trim().min(1).max(500).nullable(),
  })
  .refine((input) => input.resolution !== "dismissed" || input.note !== null, {
    message: "note is required when resolution is dismissed",
    path: ["note"],
  });
export type AnomalyFlagDecisionInput = z.infer<typeof AnomalyFlagDecisionInputSchema>;
