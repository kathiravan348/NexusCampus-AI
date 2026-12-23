import { z } from "zod";
import { IdSchema, IsoDateSchema, LocaleSchema, UtcDateTimeSchema } from "./common";

const at = (value: string) => Date.parse(value);
const trimmed = (max: number) => z.string().trim().min(1).max(max);
const unique = (values: readonly unknown[]) => new Set(values).size === values.length;
const issue = (ctx: z.RefinementCtx, path: string, message: string) =>
  ctx.addIssue({ code: "custom", path: [path], message });

export const EsgCategorySchema = z.enum(["energy", "water", "waste", "travel"]);
export type EsgCategory = z.infer<typeof EsgCategorySchema>;

export const EsgActivitySchema = z.enum([
  "electricity",
  "gas",
  "diesel",
  "solar_generated",
  "mains",
  "borewell",
  "rainwater",
  "landfill",
  "recycled",
  "composted",
  "hazardous",
  "bus",
  "car",
  "two_wheeler",
  "rail",
  "air",
  "walk_cycle",
]);
export type EsgActivity = z.infer<typeof EsgActivitySchema>;

export const EsgUnitSchema = z.enum(["kwh", "litres", "kg", "km"]);
export type EsgUnit = z.infer<typeof EsgUnitSchema>;

export const ESG_ACTIVITY_CATEGORY = {
  electricity: "energy",
  gas: "energy",
  diesel: "energy",
  solar_generated: "energy",
  mains: "water",
  borewell: "water",
  rainwater: "water",
  landfill: "waste",
  recycled: "waste",
  composted: "waste",
  hazardous: "waste",
  bus: "travel",
  car: "travel",
  two_wheeler: "travel",
  rail: "travel",
  air: "travel",
  walk_cycle: "travel",
} as const satisfies Record<EsgActivity, EsgCategory>;

export const ESG_CATEGORY_UNIT = {
  energy: "kwh",
  water: "litres",
  waste: "kg",
  travel: "km",
} as const satisfies Record<EsgCategory, EsgUnit>;

function checkPeriod(start: string, end: string, ctx: z.RefinementCtx) {
  const days = (at(end) - at(start)) / 86_400_000;
  if (days < 0 || days > 366) {
    issue(ctx, "periodEnd", "Period must span 0 to 366 days");
  }
}

/**
 * Totals per institution or facility and period. Travel is a total per mode from
 * at least 5 people, never a person id, route or location (D216 rules 1 and 9).
 */
export const EsgResourceRecordSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    institutionId: IdSchema,
    facilityId: IdSchema.nullable(),
    category: EsgCategorySchema,
    activity: EsgActivitySchema,
    unit: EsgUnitSchema,
    quantity: z.number().nonnegative(),
    source: z.enum(["meter", "manual", "import"]),
    meterId: IdSchema.nullable(),
    participantCount: z.int().min(5).nullable(),
    periodStart: IsoDateSchema,
    periodEnd: IsoDateSchema,
    recordedByStaffProfileId: IdSchema.nullable(),
    createdAt: UtcDateTimeSchema,
  })
  .superRefine((record, ctx) => {
    if (ESG_ACTIVITY_CATEGORY[record.activity] !== record.category) {
      issue(ctx, "activity", "Activity must belong to the category");
    }
    if (ESG_CATEGORY_UNIT[record.category] !== record.unit) {
      issue(ctx, "unit", "Unit must match the category");
    }
    const metered = record.source === "meter";
    if (metered !== (record.meterId !== null)) {
      issue(ctx, "meterId", "Meter id is set iff source is meter");
    }
    if (metered && record.category !== "energy" && record.category !== "water") {
      issue(ctx, "source", "Only energy and water may come from meters");
    }
    if (!metered !== (record.recordedByStaffProfileId !== null)) {
      issue(ctx, "recordedByStaffProfileId", "Staff recorder is required iff source is not meter");
    }
    if ((record.category === "travel") !== (record.participantCount !== null)) {
      issue(ctx, "participantCount", "Participant count is set iff category is travel");
    }
    checkPeriod(record.periodStart, record.periodEnd, ctx);
  });
export type EsgResourceRecord = z.infer<typeof EsgResourceRecordSchema>;

export const EsgEmissionFactorSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema.nullable(),
    activity: EsgActivitySchema,
    unit: EsgUnitSchema,
    kgCo2ePerUnit: z.number().nonnegative(),
    sourceLabel: trimmed(200),
    validFrom: IsoDateSchema,
    validTo: IsoDateSchema.nullable(),
    createdAt: UtcDateTimeSchema,
  })
  .superRefine((factor, ctx) => {
    if (factor.unit !== ESG_CATEGORY_UNIT[ESG_ACTIVITY_CATEGORY[factor.activity]]) {
      issue(ctx, "unit", "Unit must match the activity's category");
    }
    if (factor.validTo !== null && factor.validTo < factor.validFrom) {
      issue(ctx, "validTo", "validTo is before validFrom");
    }
  });
export type EsgEmissionFactor = z.infer<typeof EsgEmissionFactorSchema>;

export const EsgCarbonReportLineSchema = z
  .strictObject({
    activity: EsgActivitySchema,
    quantity: z.number().nonnegative(),
    unit: EsgUnitSchema,
    factorId: IdSchema,
    kgCo2e: z.number().nonnegative(),
  })
  .superRefine((line, ctx) => {
    if (line.unit !== ESG_CATEGORY_UNIT[ESG_ACTIVITY_CATEGORY[line.activity]]) {
      issue(ctx, "unit", "Unit must match the activity's category");
    }
  });
export type EsgCarbonReportLine = z.infer<typeof EsgCarbonReportLineSchema>;

/** A person approves; a report never names a person. */
export const EsgCarbonReportSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    institutionId: IdSchema.nullable(),
    periodStart: IsoDateSchema,
    periodEnd: IsoDateSchema,
    lines: z.array(EsgCarbonReportLineSchema).min(1).max(21),
    totalKgCo2e: z.number().nonnegative(),
    narrative: trimmed(4000).nullable(),
    status: z.enum(["draft", "approved", "withdrawn"]),
    approvedByStaffProfileId: IdSchema.nullable(),
    approvedAt: UtcDateTimeSchema.nullable(),
    createdAt: UtcDateTimeSchema,
  })
  .superRefine((report, ctx) => {
    checkPeriod(report.periodStart, report.periodEnd, ctx);
    if (!unique(report.lines.map((line) => line.activity))) {
      issue(ctx, "lines", "Line activities must be unique");
    }
    const sum = report.lines.reduce((total, line) => total + line.kgCo2e, 0);
    if (report.totalKgCo2e < sum - 0.01 || report.totalKgCo2e > sum + 0.01) {
      issue(ctx, "totalKgCo2e", "Total must equal the sum of line emissions within 0.01");
    }
    const approved = report.status !== "draft";
    if (approved !== (report.approvedByStaffProfileId !== null)) {
      issue(ctx, "approvedByStaffProfileId", "Approver is set iff status is not draft");
    }
    if (approved !== (report.approvedAt !== null)) {
      issue(ctx, "approvedAt", "approvedAt is set iff status is not draft");
    }
    if (report.approvedAt !== null && at(report.approvedAt) < at(report.createdAt)) {
      issue(ctx, "approvedAt", "approvedAt is before createdAt");
    }
  });
export type EsgCarbonReport = z.infer<typeof EsgCarbonReportSchema>;

/**
 * Drafted from the report's aggregates only. Accepting fills the narrative of
 * a draft report, it never approves the report (D216 rule 2).
 */
export const EsgReportDraftSuggestionSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    reportId: IdSchema,
    locale: LocaleSchema,
    proposedNarrative: trimmed(4000),
    highlights: z.array(trimmed(300)).min(1).max(5),
    reasons: z.array(trimmed(300)).min(1).max(5),
    decision: z.enum(["pending", "accepted", "dismissed"]),
    decidedByStaffProfileId: IdSchema.nullable(),
    decidedAt: UtcDateTimeSchema.nullable(),
    createdAt: UtcDateTimeSchema,
  })
  .superRefine((suggestion, ctx) => {
    const decided = suggestion.decision !== "pending";
    if (decided !== (suggestion.decidedByStaffProfileId !== null)) {
      issue(ctx, "decidedByStaffProfileId", "Decider is set iff decided");
    }
    if (decided !== (suggestion.decidedAt !== null)) {
      issue(ctx, "decidedAt", "decidedAt is set iff decided");
    }
    if (suggestion.decidedAt !== null && at(suggestion.decidedAt) < at(suggestion.createdAt)) {
      issue(ctx, "decidedAt", "decidedAt is before createdAt");
    }
  });
export type EsgReportDraftSuggestion = z.infer<typeof EsgReportDraftSuggestionSchema>;

/** A typed total. The server gives unit, category and source (D278). */
export const EsgRecordInputSchema = z
  .strictObject({
    institutionId: IdSchema,
    activity: EsgActivitySchema,
    quantity: z.number().nonnegative().max(1e12),
    participantCount: z.int().min(5).max(1e6).nullable(),
    periodStart: IsoDateSchema,
    periodEnd: IsoDateSchema,
  })
  .superRefine((record, ctx) => {
    const travel = ESG_ACTIVITY_CATEGORY[record.activity] === "travel";
    if (travel !== (record.participantCount !== null)) {
      issue(ctx, "participantCount", "Participant count is set iff the activity is travel");
    }
    checkPeriod(record.periodStart, record.periodEnd, ctx);
  });
export type EsgRecordInput = z.infer<typeof EsgRecordInputSchema>;

/** An institution's own factor; it counts until a later one takes over. */
export const EsgFactorInputSchema = z.strictObject({
  activity: EsgActivitySchema,
  kgCo2ePerUnit: z.number().nonnegative().max(10_000),
  sourceLabel: trimmed(200),
  validFrom: IsoDateSchema,
});
export type EsgFactorInput = z.infer<typeof EsgFactorInputSchema>;

/** Which report to make. Its numbers are never sent: the server calculates them. */
export const EsgReportInputSchema = z
  .strictObject({
    institutionId: IdSchema.nullable(),
    periodStart: IsoDateSchema,
    periodEnd: IsoDateSchema,
  })
  .superRefine((report, ctx) => checkPeriod(report.periodStart, report.periodEnd, ctx));
export type EsgReportInput = z.infer<typeof EsgReportInputSchema>;

export const EsgReportTextInputSchema = z.strictObject({ narrative: trimmed(4000).nullable() });
export type EsgReportTextInput = z.infer<typeof EsgReportTextInputSchema>;

export const EsgReportDraftDecisionInputSchema = z.strictObject({
  decision: z.enum(["accepted", "dismissed"]),
});
export type EsgReportDraftDecisionInput = z.infer<typeof EsgReportDraftDecisionInputSchema>;
