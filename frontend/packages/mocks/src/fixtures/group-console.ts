import type {
  CatalogueAdoption,
  ComparisonSuggestion,
  FranchiseAgreement,
  GroupKpiCode,
  GroupKpiUnit,
  GroupKpiValue,
  InheritedSetting,
  RoyaltyStatement,
  SettingOverride,
  SharedCatalogueItem,
} from "@nexus/contracts";
import { CAMPUS, GROUP, INSTITUTION, TENANT } from "./ids";
import { SHOP_PRODUCT } from "./ids-stage6-shop";
import {
  CATALOGUE_ADOPTION,
  FRANCHISE_AGREEMENT,
  GROUP_CATALOGUE_ITEM,
  GROUP_SETTING,
  ROYALTY_STATEMENT,
  SETTING_OVERRIDE,
} from "./ids-stage7-group";
import { FEE_HEADS } from "./ops-fees";
import { GATE_STAFF } from "./visitors-gate";

const tenant = { tenantId: TENANT.riverside };
const group = { ...tenant, groupId: GROUP.riverside };
const school = { ...tenant, institutionId: INSTITUTION.riversideSchool };
const currency = "GBP";
const createdAt = "2026-09-01T09:00:00Z";
const computedAt = "2026-12-01T09:00:00Z";

type KpiSpec = readonly [
  code: GroupKpiCode,
  unit: GroupKpiUnit,
  total: number,
  north: number | null,
  south: number | null,
];

// Admissions conversion cells at both campuses are suppressed: fewer than 5 people (D216 rule 1).
const kpis: readonly KpiSpec[] = [
  ["enrolment", "count", 200, 120, 80],
  ["attendance_rate", "bps", 9600, 9700, 9450],
  ["fee_collection_rate", "bps", 9000, 9000, 9000],
  ["fees_outstanding", "minor_units", 200_000, 120_000, 80_000],
  ["staff_count", "count", 20, 12, 8],
  ["staff_attendance_rate", "bps", 9800, 9900, 9650],
  ["admissions_conversion", "bps", 7142, null, null],
  ["learner_staff_ratio", "count", 10, 10, 10],
];

export const GROUP_KPI_VALUES: readonly GroupKpiValue[] = kpis.flatMap(
  ([code, unit, total, north, south]) =>
    [
      { institutionId: null, campusId: null, value: total },
      { institutionId: school.institutionId, campusId: null, value: total },
      { institutionId: school.institutionId, campusId: CAMPUS.riversideNorth, value: north },
      { institutionId: school.institutionId, campusId: CAMPUS.riversideSouth, value: south },
    ].map((scope) => ({
      ...group,
      ...scope,
      code,
      unit,
      currency: unit === "minor_units" ? currency : null,
      suppressed: scope.value === null,
      periodFrom: "2026-09-01",
      periodTo: "2026-11-30",
      computedAt,
    })),
);

const tuition = FEE_HEADS.find(
  (head) => head.tenantId === tenant.tenantId && head.code === "TUITION",
);
if (!tuition) throw new Error("Missing Riverside tuition fee head");
type CatalogueSpec = Pick<SharedCatalogueItem, "id" | "kind" | "name" | "sourceRefId" | "status">;

const catalogue: readonly CatalogueSpec[] = [
  {
    id: GROUP_CATALOGUE_ITEM.feeHeads,
    kind: "fee_heads",
    name: tuition.name,
    sourceRefId: tuition.id,
    status: "published",
  },
  {
    id: GROUP_CATALOGUE_ITEM.gradingSchemes,
    kind: "grading_schemes",
    name: "Standard grading scheme",
    sourceRefId: "group-source-rv-grading",
    status: "published",
  },
  {
    id: GROUP_CATALOGUE_ITEM.curriculum,
    kind: "curriculum",
    name: "Shared mathematics curriculum",
    sourceRefId: "group-source-rv-curriculum",
    status: "draft",
  },
  {
    id: GROUP_CATALOGUE_ITEM.content,
    kind: "content",
    name: "Science practice resources",
    sourceRefId: "group-source-rv-content",
    status: "published",
  },
  {
    id: GROUP_CATALOGUE_ITEM.policies,
    kind: "policies",
    name: "Previous attendance policy",
    sourceRefId: "group-source-rv-policy",
    status: "retired",
  },
  {
    id: GROUP_CATALOGUE_ITEM.messageTemplates,
    kind: "message_templates",
    name: "Term reminder",
    sourceRefId: "group-source-rv-message",
    status: "draft",
  },
  {
    id: GROUP_CATALOGUE_ITEM.storeItems,
    kind: "store_items",
    name: "Maths practice workbook",
    sourceRefId: SHOP_PRODUCT.rvWorkbook,
    status: "published",
  },
];

export const GROUP_CATALOGUE_ITEMS: readonly SharedCatalogueItem[] = catalogue.map((item) => ({
  ...group,
  ...item,
  version: 1,
  publishedAt: item.status === "draft" ? null : createdAt,
  createdAt,
  updatedAt: computedAt,
}));

export const CATALOGUE_ADOPTIONS: readonly CatalogueAdoption[] = [
  {
    ...school,
    id: CATALOGUE_ADOPTION.fees,
    itemId: GROUP_CATALOGUE_ITEM.feeHeads,
    adoptedVersion: 1,
    mode: "inherit",
    adoptedAt: computedAt,
  },
  {
    ...school,
    id: CATALOGUE_ADOPTION.grading,
    itemId: GROUP_CATALOGUE_ITEM.gradingSchemes,
    adoptedVersion: 1,
    mode: "copy",
    adoptedAt: computedAt,
  },
];

export const GROUP_SETTINGS: readonly InheritedSetting[] = [
  {
    ...group,
    id: GROUP_SETTING.attendance,
    key: "attendance.late_after_minutes",
    value: 10,
    lock: "locked",
    updatedByStaffProfileId: GATE_STAFF.rvLead,
    updatedAt: createdAt,
  },
  {
    ...group,
    id: GROUP_SETTING.fees,
    key: "fees.reminder_days",
    value: 7,
    lock: "default",
    updatedByStaffProfileId: GATE_STAFF.rvLead,
    updatedAt: createdAt,
  },
  {
    ...group,
    id: GROUP_SETTING.locale,
    key: "brand.primary_locale",
    value: "en-GB",
    lock: "default",
    updatedByStaffProfileId: GATE_STAFF.rvLead,
    updatedAt: createdAt,
  },
];

export const SETTING_OVERRIDES: readonly SettingOverride[] = [
  {
    ...school,
    id: SETTING_OVERRIDE.fees,
    key: "fees.reminder_days",
    value: 5,
    setByStaffProfileId: GATE_STAFF.rv,
    setAt: computedAt,
  },
];
const rateBps = 350;
const monthlyAmount = 25_000;
export const FRANCHISE_AGREEMENTS: readonly FranchiseAgreement[] = [
  {
    ...school,
    ...group,
    id: FRANCHISE_AGREEMENT.percent,
    basis: "percent_of_fees",
    rateBps,
    amountMinor: null,
    currency,
    startsOn: "2026-09-01",
    endsOn: "2026-11-30",
    status: "ended",
    documentFileId: null,
  },
  {
    ...school,
    ...group,
    id: FRANCHISE_AGREEMENT.monthly,
    basis: "fixed_monthly",
    rateBps: null,
    amountMinor: monthlyAmount,
    currency,
    startsOn: "2026-12-01",
    endsOn: null,
    status: "active",
    documentFileId: null,
  },
];

function percentRoyalty(baseMinor: number) {
  return Math.floor((baseMinor * rateBps) / 10_000);
}
const percentStatement = {
  ...school,
  agreementId: FRANCHISE_AGREEMENT.percent,
  currency,
  providerReference: null,
  correctsStatementId: null,
};

export const ROYALTY_STATEMENTS: readonly RoyaltyStatement[] = [
  {
    ...percentStatement,
    id: ROYALTY_STATEMENT.paid,
    periodFrom: "2026-09-01",
    periodTo: "2026-09-30",
    baseMinor: 600_000,
    royaltyMinor: percentRoyalty(600_000),
    status: "paid",
    createdAt: "2026-10-01T09:00:00Z",
    issuedAt: "2026-10-01T09:00:00Z",
    paidAt: "2026-10-05T09:00:00Z",
    providerReference: "pay_demo_rv_0001",
  },
  {
    ...percentStatement,
    id: ROYALTY_STATEMENT.issued,
    periodFrom: "2026-11-01",
    periodTo: "2026-11-30",
    baseMinor: 610_000,
    royaltyMinor: percentRoyalty(610_000),
    status: "issued",
    createdAt: computedAt,
    issuedAt: computedAt,
    paidAt: null,
  },
  {
    ...percentStatement,
    id: ROYALTY_STATEMENT.correction,
    periodFrom: "2026-11-01",
    periodTo: "2026-11-30",
    baseMinor: 605_005,
    royaltyMinor: percentRoyalty(605_005),
    status: "issued",
    createdAt: "2026-12-02T09:00:00Z",
    issuedAt: "2026-12-02T09:00:00Z",
    paidAt: null,
    correctsStatementId: ROYALTY_STATEMENT.issued,
  },
  {
    ...school,
    id: ROYALTY_STATEMENT.draft,
    agreementId: FRANCHISE_AGREEMENT.monthly,
    periodFrom: "2026-12-01",
    periodTo: "2026-12-31",
    baseMinor: 0,
    royaltyMinor: monthlyAmount,
    currency,
    status: "draft",
    createdAt: "2026-12-21T09:00:00Z",
    issuedAt: null,
    paidAt: null,
    providerReference: null,
    correctsStatementId: null,
  },
];

/** D231: Riverside has one institution; comparisons require at least two. */
export const COMPARISON_SUGGESTIONS: readonly ComparisonSuggestion[] = [];
