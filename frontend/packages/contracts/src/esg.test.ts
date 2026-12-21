import { describe, expect, it } from "vitest";
import {
  ESG_ACTIVITY_CATEGORY,
  ESG_CATEGORY_UNIT,
  EsgActivitySchema,
  EsgCarbonReportLineSchema,
  EsgCarbonReportSchema,
  EsgEmissionFactorSchema,
  EsgReportDraftSuggestionSchema,
  EsgResourceRecordSchema,
} from "./esg";

const createdAt = "2026-12-21T09:00:00Z";
const later = "2026-12-21T10:00:00Z";
const earlier = "2026-12-21T08:00:00Z";
const electricity = {
  id: "resource-1",
  tenantId: "tenant-1",
  institutionId: "institution-1",
  facilityId: "facility-1",
  category: "energy",
  activity: "electricity",
  unit: "kwh",
  quantity: 100,
  source: "meter",
  meterId: "meter-1",
  participantCount: null,
  periodStart: "2026-12-01",
  periodEnd: "2026-12-20",
  recordedByStaffProfileId: null,
  createdAt,
};
const waste = {
  ...electricity,
  id: "resource-2",
  category: "waste",
  activity: "recycled",
  unit: "kg",
  source: "manual",
  meterId: null,
  recordedByStaffProfileId: "staff-1",
};
const travel = {
  ...waste,
  id: "resource-3",
  facilityId: null,
  category: "travel",
  activity: "bus",
  unit: "km",
  participantCount: 40,
  source: "import",
};
const factor = {
  id: "factor-1",
  tenantId: null,
  activity: "electricity",
  unit: "kwh",
  kgCo2ePerUnit: 0.5,
  sourceLabel: "Example grid factor",
  validFrom: "2026-01-01",
  validTo: null,
  createdAt,
};
const line = {
  activity: "electricity",
  quantity: 100,
  unit: "kwh",
  factorId: factor.id,
  kgCo2e: 50,
};
const wasteLine = {
  activity: "recycled",
  quantity: 100,
  unit: "kg",
  factorId: "factor-2",
  kgCo2e: 10,
};
const draft = {
  id: "report-1",
  tenantId: electricity.tenantId,
  institutionId: electricity.institutionId,
  periodStart: electricity.periodStart,
  periodEnd: electricity.periodEnd,
  lines: [line, wasteLine],
  totalKgCo2e: 60,
  narrative: null,
  status: "draft",
  approvedByStaffProfileId: null,
  approvedAt: null,
  createdAt,
};
const approved = {
  ...draft,
  institutionId: null,
  status: "approved",
  approvedByStaffProfileId: "staff-1",
  approvedAt: later,
};
const pending = {
  id: "suggestion-1",
  tenantId: draft.tenantId,
  reportId: draft.id,
  locale: "en-IN",
  proposedNarrative: "Electricity accounted for 50 kg CO2e.",
  highlights: ["Total emissions were 60 kg CO2e."],
  reasons: ["Electricity was the largest contributor."],
  decision: "pending",
  decidedByStaffProfileId: null,
  decidedAt: null,
  createdAt,
};
const accepted = {
  ...pending,
  decision: "accepted",
  decidedByStaffProfileId: "staff-1",
  decidedAt: later,
};

describe("ESG resource records", () => {
  it.each([
    electricity,
    waste,
    travel,
    { ...electricity, category: "water", activity: "mains", unit: "litres" },
    { ...travel, participantCount: 5, quantity: 0 },
    { ...electricity, periodStart: "2024-01-01", periodEnd: "2025-01-01" },
    { ...electricity, periodEnd: electricity.periodStart },
  ])("accepts aggregate resource records", (value) => {
    expect(EsgResourceRecordSchema.parse(value)).toEqual(value);
  });

  it.each([
    { ...electricity, extra: true },
    { ...travel, personId: "person-1" },
    { ...travel, latitude: 10 },
    { ...travel, route: "route-1" },
    { ...electricity, activity: "recycled" },
    { ...electricity, category: "water", activity: "mains" },
    { ...electricity, meterId: null },
    { ...waste, meterId: "meter-1" },
    { ...waste, source: "meter", meterId: "meter-1", recordedByStaffProfileId: null },
    { ...waste, recordedByStaffProfileId: null },
    { ...travel, recordedByStaffProfileId: null },
    { ...electricity, recordedByStaffProfileId: "staff-1" },
    { ...travel, participantCount: 4 },
    { ...travel, participantCount: null },
    { ...travel, participantCount: undefined },
    { ...travel, participantCount: 5.5 },
    { ...electricity, participantCount: 40 },
    { ...electricity, periodEnd: "2026-11-30" },
    { ...electricity, periodStart: "2024-01-01", periodEnd: "2025-01-02" },
    { ...electricity, quantity: -1 },
  ])("rejects invalid records (%j)", (value) => {
    expect(EsgResourceRecordSchema.safeParse(value).success).toBe(false);
  });
});

describe("ESG emission factors and report lines", () => {
  it.each([
    factor,
    { ...factor, tenantId: "tenant-1", validTo: "2026-12-31" },
    { ...factor, kgCo2ePerUnit: 0, validTo: factor.validFrom },
  ])("accepts valid factors", (value) => {
    expect(EsgEmissionFactorSchema.parse(value)).toEqual(value);
  });

  it.each(EsgActivitySchema.options)("uses the category unit for %s", (activity) => {
    const unit = ESG_CATEGORY_UNIT[ESG_ACTIVITY_CATEGORY[activity]];
    expect(EsgEmissionFactorSchema.parse({ ...factor, activity, unit }).unit).toBe(unit);
    expect(EsgCarbonReportLineSchema.parse({ ...line, activity, unit }).unit).toBe(unit);
  });

  it.each([
    { validTo: "2025-12-31" },
    { unit: "litres" },
    { kgCo2ePerUnit: -1 },
    { sourceLabel: " " },
    { sourceLabel: "a".repeat(201) },
    { extra: true },
  ])("rejects invalid factors (%j)", (changes) => {
    expect(EsgEmissionFactorSchema.safeParse({ ...factor, ...changes }).success).toBe(false);
  });

  it.each([{ unit: "kg" }, { quantity: -1 }, { kgCo2e: -1 }, { personId: "person-1" }])(
    "rejects invalid lines (%j)",
    (changes) => {
      expect(EsgCarbonReportLineSchema.safeParse({ ...line, ...changes }).success).toBe(false);
    },
  );

  it("trims the source label", () => {
    expect(EsgEmissionFactorSchema.parse({ ...factor, sourceLabel: " Grid " }).sourceLabel).toBe(
      "Grid",
    );
  });
});

describe("ESG carbon reports", () => {
  it.each([
    draft,
    approved,
    { ...approved, status: "withdrawn" },
    { ...draft, totalKgCo2e: 60.01 },
    { ...draft, totalKgCo2e: 59.99 },
  ])("accepts valid reports", (value) => {
    expect(EsgCarbonReportSchema.parse(value)).toEqual(value);
  });

  it.each([
    { ...draft, extra: true },
    { ...draft, lines: [] },
    { ...draft, lines: [line, line], totalKgCo2e: 100 },
    { ...draft, totalKgCo2e: 61 },
    { ...draft, totalKgCo2e: -1 },
    { ...draft, periodEnd: "2026-11-30" },
    { ...draft, periodStart: "2024-01-01", periodEnd: "2025-01-02" },
    { ...approved, approvedByStaffProfileId: null },
    { ...approved, approvedAt: null },
    { ...approved, approvedAt: earlier },
    { ...draft, approvedAt: later },
    { ...draft, approvedByStaffProfileId: "staff-1" },
    { ...draft, narrative: " " },
    { ...draft, narrative: "a".repeat(4001) },
  ])("rejects invalid reports (%j)", (value) => {
    expect(EsgCarbonReportSchema.safeParse(value).success).toBe(false);
  });
});

describe("ESG AI report drafts", () => {
  it.each([pending, accepted, { ...accepted, decision: "dismissed" }])(
    "accepts suggestions with the appropriate human decision",
    (value) => {
      expect(EsgReportDraftSuggestionSchema.parse(value)).toEqual(value);
    },
  );

  it.each([
    { ...pending, extra: true },
    { ...pending, reasons: [] },
    { ...pending, reasons: undefined },
    { ...pending, highlights: [] },
    { ...pending, highlights: Array(6).fill("Highlight") },
    { ...pending, reasons: [" "] },
    { ...pending, proposedNarrative: "a".repeat(4001) },
    { ...pending, decidedAt: later },
    { ...pending, decidedByStaffProfileId: "staff-1" },
    { ...accepted, decidedAt: null },
    { ...accepted, decidedAt: earlier },
    { ...accepted, decidedByStaffProfileId: null },
  ])("rejects invalid suggestions (%j)", (value) => {
    expect(EsgReportDraftSuggestionSchema.safeParse(value).success).toBe(false);
  });
});
