import { describe, expect, it } from "vitest";
import {
  CatalogueAdoptionSchema,
  ComparisonSuggestionSchema,
  FranchiseAgreementSchema,
  GroupKpiValueSchema,
  InheritedSettingSchema,
  RoyaltyStatementSchema,
  SettingOverrideSchema,
  SharedCatalogueItemSchema,
} from "./group-console";

const tenantId = "tenant-group";
const groupId = "group-1";
const institutionId = "institution-1";
const createdAt = "2026-01-01T00:00:00Z";
const updatedAt = "2026-02-01T00:00:00Z";
const period = { periodFrom: "2026-01-01", periodTo: "2026-01-31" };

const kpi = {
  tenantId,
  groupId,
  institutionId: null,
  campusId: null,
  code: "enrolment",
  ...period,
  unit: "count",
  value: 500,
  currency: null,
  suppressed: false,
  computedAt: updatedAt,
};

const item = {
  id: "catalogue-1",
  tenantId,
  groupId,
  kind: "fee_heads",
  sourceRefId: "fee-head-1",
  name: "Tuition",
  version: 1,
  status: "published",
  publishedAt: updatedAt,
  createdAt,
  updatedAt,
};

const setting = {
  id: "setting-1",
  tenantId,
  groupId,
  key: "fees.payment_terms",
  value: { days: 30 },
  lock: "locked",
  updatedByStaffProfileId: "staff-1",
  updatedAt,
};

const override = {
  id: "override-1",
  tenantId,
  institutionId,
  key: setting.key,
  value: { days: 45 },
  setByStaffProfileId: "staff-2",
  setAt: updatedAt,
};

const agreement = {
  id: "agreement-1",
  tenantId,
  groupId,
  institutionId,
  basis: "percent_of_fees",
  rateBps: 500,
  amountMinor: null,
  currency: "INR",
  startsOn: "2026-01-01",
  endsOn: null,
  status: "active",
  documentFileId: "file-1.pdf",
};

const statement = {
  id: "statement-1",
  tenantId,
  agreementId: agreement.id,
  institutionId,
  ...period,
  baseMinor: 100000,
  royaltyMinor: 5000,
  currency: "INR",
  status: "issued",
  issuedAt: updatedAt,
  paidAt: null,
  providerReference: null,
  correctsStatementId: null,
  createdAt: updatedAt,
};

const suggestion = {
  id: "comparison-1",
  tenantId,
  groupId,
  kpiCodes: ["enrolment", "attendance_rate"],
  institutionIds: [institutionId, "institution-2"],
  ...period,
  summary: "Review attendance trends across institutions.",
  reasons: ["Attendance rates differ across institutions."],
  decision: "pending",
  decidedByStaffProfileId: null,
  decidedAt: null,
  createdAt,
};

describe("Group KPIs", () => {
  it.each([
    kpi,
    {
      ...kpi,
      institutionId,
      campusId: "campus-1",
      code: "attendance_rate",
      unit: "bps",
      value: 9500,
    },
    { ...kpi, suppressed: true, value: null },
    { ...kpi, code: "fees_outstanding", unit: "minor_units", currency: "INR" },
  ])("accepts aggregate cells", (value) => {
    expect(GroupKpiValueSchema.parse(value)).toEqual(value);
  });

  it.each([
    { personId: "person-1" },
    { campusId: "campus-1" },
    { unit: "bps", value: 10001 },
    { suppressed: true },
    { unit: "minor_units" },
    { currency: "INR" },
    { periodTo: "2027-02-05" },
    { periodTo: "2025-12-31" },
    { value: -1 },
  ])("rejects invalid cells (%j)", (changes) => {
    expect(GroupKpiValueSchema.safeParse({ ...kpi, ...changes }).success).toBe(false);
  });
});

describe("Shared catalogues", () => {
  it("accepts published fee heads and inherited adoptions", () => {
    expect(SharedCatalogueItemSchema.parse(item)).toEqual(item);
    const adoption = {
      id: "adoption-1",
      tenantId,
      itemId: item.id,
      institutionId,
      adoptedVersion: 1,
      mode: "inherit",
      adoptedAt: updatedAt,
    };
    expect(CatalogueAdoptionSchema.parse(adoption)).toEqual(adoption);
    expect(CatalogueAdoptionSchema.safeParse({ ...adoption, adoptedVersion: 0 }).success).toBe(
      false,
    );
    expect(CatalogueAdoptionSchema.safeParse({ ...adoption, extra: true }).success).toBe(false);
  });

  it.each([
    { status: "draft" },
    { publishedAt: null },
    { updatedAt: "2025-12-31T00:00:00Z" },
    { version: 0 },
    { extra: true },
  ])("rejects invalid catalogue items (%j)", (changes) => {
    expect(SharedCatalogueItemSchema.safeParse({ ...item, ...changes }).success).toBe(false);
  });
});

describe("Settings", () => {
  it("accepts locked settings and a default with an institution override", () => {
    expect(InheritedSettingSchema.parse(setting)).toEqual(setting);
    const defaultSetting = { ...setting, lock: "default" };
    expect(InheritedSettingSchema.parse(defaultSetting)).toEqual(defaultSetting);
    expect(SettingOverrideSchema.parse(override)).toEqual(override);
  });

  it.each([
    { key: "Invalid.setting" },
    { key: "single" },
    { value: "a".repeat(4095) },
    { value: "அ".repeat(1500) },
    { extra: true },
  ])("rejects invalid settings", (changes) => {
    expect(InheritedSettingSchema.safeParse({ ...setting, ...changes }).success).toBe(false);
    expect(SettingOverrideSchema.safeParse({ ...override, ...changes }).success).toBe(false);
  });

  it("allows a serialised value of exactly 4096 bytes", () => {
    expect(InheritedSettingSchema.safeParse({ ...setting, value: "a".repeat(4094) }).success).toBe(
      true,
    );
  });
});

describe("Franchise agreements", () => {
  it.each([
    agreement,
    { ...agreement, basis: "fixed_monthly", rateBps: null, amountMinor: 100000 },
    { ...agreement, basis: "fixed_per_learner", rateBps: null, amountMinor: 500 },
  ])("accepts agreement bases", (value) => {
    expect(FranchiseAgreementSchema.parse(value)).toEqual(value);
  });

  it.each([
    { rateBps: null },
    { rateBps: 10001 },
    { amountMinor: 100 },
    { basis: "fixed_monthly", rateBps: null },
    { status: "ended" },
    { endsOn: "2025-12-31" },
    { documentFileId: "https://example.test/document" },
    { extra: true },
  ])("rejects invalid agreements (%j)", (changes) => {
    expect(FranchiseAgreementSchema.safeParse({ ...agreement, ...changes }).success).toBe(false);
  });
});

describe("Royalty statements", () => {
  it.each([
    statement,
    { ...statement, status: "paid", paidAt: updatedAt, providerReference: "payment-1" },
    { ...statement, id: "statement-2", correctsStatementId: statement.id, royaltyMinor: 4500 },
  ])("accepts issued, paid and correcting statements", (value) => {
    expect(RoyaltyStatementSchema.parse(value)).toEqual(value);
  });

  it.each([
    { status: "paid" },
    { status: "paid", paidAt: createdAt },
    { paidAt: updatedAt },
    { status: "draft" },
    { issuedAt: null },
    { periodTo: "2025-12-31" },
    { royaltyMinor: -1 },
    { bankNumber: "123456789" },
  ])("rejects invalid statements (%j)", (changes) => {
    expect(RoyaltyStatementSchema.safeParse({ ...statement, ...changes }).success).toBe(false);
  });
});

describe("Comparison suggestions", () => {
  it.each([
    suggestion,
    {
      ...suggestion,
      decision: "accepted",
      decidedAt: updatedAt,
      decidedByStaffProfileId: "staff-1",
    },
    {
      ...suggestion,
      decision: "dismissed",
      decidedAt: updatedAt,
      decidedByStaffProfileId: "staff-1",
    },
  ])("accepts pending and human-decided comparisons", (value) => {
    expect(ComparisonSuggestionSchema.parse(value)).toEqual(value);
  });

  it.each([
    { institutionIds: [institutionId] },
    { institutionIds: [institutionId, institutionId] },
    { kpiCodes: ["enrolment", "enrolment"] },
    { decision: "accepted", decidedByStaffProfileId: "staff-1" },
    { decision: "accepted", decidedAt: updatedAt },
    { decidedAt: updatedAt },
    { periodTo: "2025-12-31" },
    { reasons: [] },
    { summary: " " },
    { personId: "person-1" },
  ])("rejects invalid comparisons (%j)", (changes) => {
    expect(ComparisonSuggestionSchema.safeParse({ ...suggestion, ...changes }).success).toBe(false);
  });
});
