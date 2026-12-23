import { z } from "zod";
import {
  CurrencyCodeSchema,
  IdSchema,
  IsoDateSchema,
  LocaleSchema,
  MinorUnitsSchema,
  NameSchema,
  UtcDateTimeSchema,
} from "./common";

const at = (value: string) => Date.parse(value);
const trimmed = (max: number) => z.string().trim().min(1).max(max);
const unique = (values: readonly unknown[]) => new Set(values).size === values.length;
const issue = (ctx: z.RefinementCtx, path: string, message: string) =>
  ctx.addIssue({ code: "custom", path: [path], message });

export const GroupKpiCodeSchema = z.enum([
  "enrolment",
  "attendance_rate",
  "fee_collection_rate",
  "fees_outstanding",
  "staff_count",
  "staff_attendance_rate",
  "admissions_conversion",
  "learner_staff_ratio",
]);
export type GroupKpiCode = z.infer<typeof GroupKpiCodeSchema>;

export const GroupKpiUnitSchema = z.enum(["count", "bps", "minor_units"]);
export type GroupKpiUnit = z.infer<typeof GroupKpiUnitSchema>;

/**
 * Aggregates only: no person id, name or row ever appears.
 * The server suppresses any cell built from fewer than 5 people (D216 rule 1).
 */
export const GroupKpiValueSchema = z
  .strictObject({
    tenantId: IdSchema,
    groupId: IdSchema,
    institutionId: IdSchema.nullable(),
    campusId: IdSchema.nullable(),
    code: GroupKpiCodeSchema,
    periodFrom: IsoDateSchema,
    periodTo: IsoDateSchema,
    unit: GroupKpiUnitSchema,
    value: z.int().min(0).nullable(),
    currency: CurrencyCodeSchema.nullable(),
    suppressed: z.boolean(),
    computedAt: UtcDateTimeSchema,
  })
  .superRefine((k, ctx) => {
    if (k.campusId !== null && k.institutionId === null) {
      issue(ctx, "institutionId", "A campus requires an institution");
    }
    if (k.periodTo < k.periodFrom || at(k.periodTo) - at(k.periodFrom) > 366 * 86_400_000) {
      issue(ctx, "periodTo", "Period must be ordered and at most 366 days");
    }
    if ((k.unit === "minor_units") !== (k.currency !== null)) {
      issue(ctx, "currency", "Currency is set iff unit is minor_units");
    }
    if (k.suppressed && k.value !== null) issue(ctx, "value", "Suppressed cells have no value");
    if (k.unit === "bps" && k.value !== null && k.value > 10_000) {
      issue(ctx, "value", "Basis points must be at most 10000");
    }
  });
export type GroupKpiValue = z.infer<typeof GroupKpiValueSchema>;

export const SharedCatalogueKindSchema = z.enum([
  "fee_heads",
  "grading_schemes",
  "curriculum",
  "content",
  "policies",
  "message_templates",
  "store_items",
]);
export type SharedCatalogueKind = z.infer<typeof SharedCatalogueKindSchema>;

export const SharedCatalogueStatusSchema = z.enum(["draft", "published", "retired"]);
export type SharedCatalogueStatus = z.infer<typeof SharedCatalogueStatusSchema>;

export const SharedCatalogueItemSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    groupId: IdSchema,
    kind: SharedCatalogueKindSchema,
    sourceRefId: IdSchema,
    name: NameSchema,
    version: z.int().min(1),
    status: SharedCatalogueStatusSchema,
    publishedAt: UtcDateTimeSchema.nullable(),
    createdAt: UtcDateTimeSchema,
    updatedAt: UtcDateTimeSchema,
  })
  .superRefine((item, ctx) => {
    if ((item.status !== "draft") !== (item.publishedAt !== null)) {
      issue(ctx, "publishedAt", "publishedAt is set iff published or retired");
    }
    if (at(item.updatedAt) < at(item.createdAt)) {
      issue(ctx, "updatedAt", "updatedAt is before createdAt");
    }
  });
export type SharedCatalogueItem = z.infer<typeof SharedCatalogueItemSchema>;

export const CatalogueAdoptionModeSchema = z.enum(["inherit", "copy"]);
export type CatalogueAdoptionMode = z.infer<typeof CatalogueAdoptionModeSchema>;

/** Inherit follows new versions; copy keeps its own version. */
export const CatalogueAdoptionSchema = z.strictObject({
  id: IdSchema,
  tenantId: IdSchema,
  itemId: IdSchema,
  institutionId: IdSchema,
  adoptedVersion: z.int().min(1),
  mode: CatalogueAdoptionModeSchema,
  adoptedAt: UtcDateTimeSchema,
});
export type CatalogueAdoption = z.infer<typeof CatalogueAdoptionSchema>;

export const SettingKeySchema = z
  .string()
  .max(80)
  .regex(/^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*){1,4}$/);
export type SettingKey = z.infer<typeof SettingKeySchema>;

const SettingValueSchema = z
  .json()
  .refine((value) => new TextEncoder().encode(JSON.stringify(value)).length <= 4096, {
    message: "Serialised setting value must be at most 4 KB",
  });

export const SettingLockSchema = z.enum(["locked", "default"]);
export type SettingLock = z.infer<typeof SettingLockSchema>;

/** The server refuses overrides of locked keys. Secrets belong in OpenBao. */
export const InheritedSettingSchema = z.strictObject({
  id: IdSchema,
  tenantId: IdSchema,
  groupId: IdSchema,
  key: SettingKeySchema,
  value: SettingValueSchema,
  lock: SettingLockSchema,
  updatedByStaffProfileId: IdSchema,
  updatedAt: UtcDateTimeSchema,
});
export type InheritedSetting = z.infer<typeof InheritedSettingSchema>;

export const SettingOverrideSchema = z.strictObject({
  id: IdSchema,
  tenantId: IdSchema,
  institutionId: IdSchema,
  key: SettingKeySchema,
  value: SettingValueSchema,
  setByStaffProfileId: IdSchema,
  setAt: UtcDateTimeSchema,
});
export type SettingOverride = z.infer<typeof SettingOverrideSchema>;

export const RoyaltyBasisSchema = z.enum(["percent_of_fees", "fixed_per_learner", "fixed_monthly"]);
export type RoyaltyBasis = z.infer<typeof RoyaltyBasisSchema>;

export const FranchiseAgreementStatusSchema = z.enum(["active", "ended"]);
export type FranchiseAgreementStatus = z.infer<typeof FranchiseAgreementStatusSchema>;

/** D126 opaque file id: no URL, no storage path. */
const DocumentFileIdSchema = z.string().regex(/^[A-Za-z0-9_-][A-Za-z0-9_.-]{0,127}$/, {
  message: "Must be an opaque file id",
});

export const FranchiseAgreementSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    groupId: IdSchema,
    institutionId: IdSchema,
    basis: RoyaltyBasisSchema,
    rateBps: z.int().min(1).max(10_000).nullable(),
    amountMinor: MinorUnitsSchema.min(1).nullable(),
    currency: CurrencyCodeSchema,
    startsOn: IsoDateSchema,
    endsOn: IsoDateSchema.nullable(),
    status: FranchiseAgreementStatusSchema,
    documentFileId: DocumentFileIdSchema.nullable(),
  })
  .superRefine((a, ctx) => {
    const percent = a.basis === "percent_of_fees";
    if (percent !== (a.rateBps !== null)) {
      issue(ctx, "rateBps", "rateBps is set iff percent_of_fees");
    }
    if (percent === (a.amountMinor !== null)) {
      issue(ctx, "amountMinor", "amountMinor is set iff using a fixed basis");
    }
    if (a.endsOn !== null && a.endsOn < a.startsOn) {
      issue(ctx, "endsOn", "endsOn is before startsOn");
    }
    if (a.status === "ended" && a.endsOn === null) {
      issue(ctx, "endsOn", "Ended agreements require endsOn");
    }
  });
export type FranchiseAgreement = z.infer<typeof FranchiseAgreementSchema>;

export const RoyaltyStatementStatusSchema = z.enum(["draft", "issued", "paid", "disputed"]);
export type RoyaltyStatementStatus = z.infer<typeof RoyaltyStatementStatusSchema>;

/** Corrections are new statements, never edits. Only provider references, never card or bank numbers. */
export const RoyaltyStatementSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    agreementId: IdSchema,
    institutionId: IdSchema,
    periodFrom: IsoDateSchema,
    periodTo: IsoDateSchema,
    baseMinor: MinorUnitsSchema.min(0),
    royaltyMinor: MinorUnitsSchema.min(0),
    currency: CurrencyCodeSchema,
    status: RoyaltyStatementStatusSchema,
    issuedAt: UtcDateTimeSchema.nullable(),
    paidAt: UtcDateTimeSchema.nullable(),
    providerReference: trimmed(100).nullable(),
    correctsStatementId: IdSchema.nullable(),
    createdAt: UtcDateTimeSchema,
  })
  .superRefine((s, ctx) => {
    if (s.periodTo < s.periodFrom) issue(ctx, "periodTo", "periodTo is before periodFrom");
    if ((s.status !== "draft") !== (s.issuedAt !== null)) {
      issue(ctx, "issuedAt", "issuedAt is set iff not draft");
    }
    if ((s.status === "paid") !== (s.paidAt !== null)) {
      issue(ctx, "paidAt", "paidAt is set iff paid");
    }
    if (s.paidAt !== null && s.issuedAt !== null && at(s.paidAt) < at(s.issuedAt)) {
      issue(ctx, "paidAt", "paidAt is before issuedAt");
    }
  });
export type RoyaltyStatement = z.infer<typeof RoyaltyStatementSchema>;

export const ComparisonDecisionSchema = z.enum(["pending", "accepted", "dismissed"]);
export type ComparisonDecision = z.infer<typeof ComparisonDecisionSchema>;

/** AI suggestion built from GroupKpiValue aggregates only. It never ranks or names a person (D216 rule 2). */
export const ComparisonSuggestionSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    groupId: IdSchema,
    kpiCodes: z.array(GroupKpiCodeSchema).min(1).max(6),
    institutionIds: z.array(IdSchema).min(2).max(20),
    periodFrom: IsoDateSchema,
    periodTo: IsoDateSchema,
    summary: trimmed(2000),
    reasons: z.array(trimmed(300)).min(1).max(5),
    decision: ComparisonDecisionSchema,
    decidedByStaffProfileId: IdSchema.nullable(),
    decidedAt: UtcDateTimeSchema.nullable(),
    createdAt: UtcDateTimeSchema,
  })
  .superRefine((s, ctx) => {
    if (!unique(s.kpiCodes)) issue(ctx, "kpiCodes", "KPI codes must be unique");
    if (!unique(s.institutionIds)) issue(ctx, "institutionIds", "Institutions must be unique");
    if (s.periodTo < s.periodFrom) issue(ctx, "periodTo", "periodTo is before periodFrom");
    const decided = s.decision !== "pending";
    if (decided !== (s.decidedByStaffProfileId !== null) || decided !== (s.decidedAt !== null)) {
      issue(ctx, "decidedAt", "Decider and decidedAt are set iff decided");
    }
    if (s.decidedAt !== null && at(s.decidedAt) < at(s.createdAt)) {
      issue(ctx, "decidedAt", "decidedAt is before createdAt");
    }
  });
export type ComparisonSuggestion = z.infer<typeof ComparisonSuggestionSchema>;

/** A person's answer to an AI comparison. It changes no figure and no setting (D216 rule 2). */
export const ComparisonDecisionInputSchema = z.strictObject({
  decision: z.enum(["accepted", "dismissed"]),
});
export type ComparisonDecisionInput = z.infer<typeof ComparisonDecisionInputSchema>;

/** Draft → published → retired; no step back (D259). */
export const CatalogueStatusInputSchema = z.strictObject({
  status: z.enum(["published", "retired"]),
});
export type CatalogueStatusInput = z.infer<typeof CatalogueStatusInputSchema>;

/** The server fills in the version: always the item's current one. */
export const CatalogueAdoptionInputSchema = z.strictObject({
  itemId: IdSchema,
  institutionId: IdSchema,
  mode: CatalogueAdoptionModeSchema,
});
export type CatalogueAdoptionInput = z.infer<typeof CatalogueAdoptionInputSchema>;

/** The settings people may change today, each with its own limits. Any other key is refused (D260). */
export const GROUP_SETTING_VALUES = {
  "attendance.late_after_minutes": z.int().min(0).max(120),
  "fees.reminder_days": z.int().min(0).max(60),
  "brand.primary_locale": LocaleSchema,
} as const;
export type EditableSettingKey = keyof typeof GROUP_SETTING_VALUES;

export const isEditableSetting = (key: string): key is EditableSettingKey =>
  Object.hasOwn(GROUP_SETTING_VALUES, key);

const valueFor = (key: string) => (isEditableSetting(key) ? GROUP_SETTING_VALUES[key] : z.never());

export interface GroupSettingInput {
  readonly value: string | number;
  readonly lock: SettingLock;
}
/** A change of one group value. */
export const groupSettingInputFor = (key: string): z.ZodType<GroupSettingInput> =>
  z.strictObject({ value: valueFor(key), lock: SettingLockSchema });

export interface SettingOverrideInput {
  readonly institutionId: string;
  readonly value: string | number;
}
/** One institution's own value; sent again, it replaces the one before. */
export const settingOverrideInputFor = (key: string): z.ZodType<SettingOverrideInput> =>
  z.strictObject({ institutionId: IdSchema, value: valueFor(key) });

/** The corrected fee total of one period. The server works out the royalty; it is never sent (D261). */
export const RoyaltyCorrectionInputSchema = z.strictObject({
  baseMinor: MinorUnitsSchema.min(0).max(100_000_000_000),
});
export type RoyaltyCorrectionInput = z.infer<typeof RoyaltyCorrectionInputSchema>;

/** A share of the fees, rounded down to whole minor units. */
export const royaltyOf = (baseMinor: number, rateBps: number): number =>
  Math.floor((baseMinor * rateBps) / 10_000);

/** A sent statement that nothing has replaced yet and whose royalty follows the fees (D261). */
export const canCorrectStatement = (
  statement: RoyaltyStatement,
  agreement: FranchiseAgreement,
  statements: readonly RoyaltyStatement[],
): boolean =>
  agreement.rateBps !== null &&
  (statement.status === "issued" || statement.status === "disputed") &&
  !statements.some((row) => row.correctsStatementId === statement.id);
