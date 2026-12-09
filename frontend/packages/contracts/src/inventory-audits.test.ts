import { describe, expect, it } from "vitest";
import {
  AssetAuditLineSchema,
  AssetAuditSchema,
  StockCountInputSchema,
  StockCountLineInputSchema,
  StockCountLineSchema,
  StockCountSchema,
  StockCountStatusInputSchema,
  StockReorderDecisionInputSchema,
  StockReorderSuggestionSchema,
  type AssetAudit,
  type AssetAuditLine,
  type StockCount,
  type StockCountLine,
  type StockReorderSuggestion,
} from "./inventory-audits";

describe("inventory audit write contracts", () => {
  it("accepts count input and restricts count status changes to the write shape", () => {
    expect(
      StockCountInputSchema.safeParse({ storeId: "str_1", scheduledOn: "2026-09-20" }).success,
    ).toBe(true);
    expect(StockCountStatusInputSchema.safeParse({ status: "counting" }).success).toBe(true);
    expect(StockCountStatusInputSchema.safeParse({ status: "planned" }).success).toBe(false);
  });

  it("accepts an empty count and derives expected quantities on the server", () => {
    const input = {
      clientId: "550e8400-e29b-41d4-a716-446655440000",
      stockCountId: "sc_1",
      stockItemId: "itm_1",
      countedQuantity: 0,
      note: null,
      countedAt: "2026-09-20T09:15:00Z",
    };
    expect(StockCountLineInputSchema.parse(input)).toEqual(input);
    expect(StockCountLineInputSchema.safeParse({ ...input, countedQuantity: -1 }).success).toBe(
      false,
    );
    expect(StockCountLineInputSchema.safeParse({ ...input, expectedQuantity: 0 }).success).toBe(
      false,
    );
  });

  it("requires a bounded quantity for edits and rejects it for other decisions", () => {
    expect(
      StockReorderDecisionInputSchema.safeParse({ decision: "edited", decidedQuantity: 100_000 })
        .success,
    ).toBe(true);
    expect(
      StockReorderDecisionInputSchema.safeParse({ decision: "edited", decidedQuantity: 100_001 })
        .success,
    ).toBe(false);
    expect(
      StockReorderDecisionInputSchema.safeParse({ decision: "accepted", decidedQuantity: 1 })
        .success,
    ).toBe(false);
  });
});

const baseCount: StockCount = {
  id: "sc_1",
  tenantId: "ten_1",
  storeId: "str_1",
  status: "planned",
  scheduledOn: "2026-09-20",
  startedAt: null,
  submittedByStaffProfileId: null,
  submittedAt: null,
  approvedByStaffProfileId: null,
  approvedAt: null,
  createdAt: "2026-09-15T08:00:00Z",
  updatedAt: "2026-09-15T08:00:00Z",
};

const submittedCount: StockCount = {
  ...baseCount,
  status: "submitted",
  startedAt: "2026-09-20T08:00:00Z",
  submittedByStaffProfileId: "stf_1",
  submittedAt: "2026-09-20T11:00:00Z",
};

const baseCountLine: StockCountLine = {
  id: "scl_1",
  clientId: "550e8400-e29b-41d4-a716-446655440000",
  tenantId: "ten_1",
  stockCountId: "sc_1",
  stockItemId: "itm_1",
  expectedQuantity: 20,
  countedQuantity: 20,
  variance: 0,
  note: null,
  countedByStaffProfileId: "stf_1",
  countedAt: "2026-09-20T09:15:00Z",
  createdAt: "2026-09-20T09:16:00Z",
};

const baseAudit: AssetAudit = {
  id: "aa_1",
  tenantId: "ten_1",
  institutionId: "inst_1",
  status: "open",
  startedOn: "2026-09-10",
  closedOn: null,
  createdAt: "2026-09-10T08:00:00Z",
  updatedAt: "2026-09-10T08:00:00Z",
};

const baseAuditLine: AssetAuditLine = {
  id: "aal_1",
  tenantId: "ten_1",
  assetAuditId: "aa_1",
  assetId: "ast_1",
  result: "found",
  foundLocationText: null,
  note: null,
  photoFileId: null,
  checkedByStaffProfileId: "stf_1",
  checkedAt: "2026-09-11T10:00:00Z",
};

const baseSuggestion: StockReorderSuggestion = {
  id: "srs_1",
  tenantId: "ten_1",
  storeId: "str_1",
  stockItemId: "itm_1",
  aiGenerated: true,
  suggestedQuantity: 50,
  reasons: ["On-hand stock is below the reorder level", "Average monthly issue is 45 packs"],
  createdAt: "2026-09-15T07:00:00Z",
  decision: "pending",
  decidedQuantity: null,
  decidedByStaffProfileId: null,
  decidedAt: null,
};

const okCount = (v: unknown) => StockCountSchema.safeParse(v).success;
const okLine = (v: unknown) => StockCountLineSchema.safeParse(v).success;
const okAudit = (v: unknown) => AssetAuditSchema.safeParse(v).success;
const okAuditLine = (v: unknown) => AssetAuditLineSchema.safeParse(v).success;
const okSuggestion = (v: unknown) => StockReorderSuggestionSchema.safeParse(v).success;

describe("StockCountSchema", () => {
  it("accepts a stock count in each valid status", () => {
    expect(okCount(baseCount)).toBe(true);
    expect(okCount({ ...baseCount, status: "counting", startedAt: "2026-09-20T08:00:00Z" })).toBe(
      true,
    );
    expect(okCount(submittedCount)).toBe(true);
    expect(
      okCount({
        ...submittedCount,
        status: "approved",
        approvedByStaffProfileId: "stf_2",
        approvedAt: "2026-09-20T12:00:00Z",
      }),
    ).toBe(true);
    expect(okCount({ ...baseCount, status: "cancelled" })).toBe(true);
    expect(okCount({ ...baseCount, status: "cancelled", startedAt: "2026-09-20T08:00:00Z" })).toBe(
      true,
    );
  });

  it("rejects invalid lifecycle, self-approval, timestamp order and extra keys", () => {
    expect(okCount({ ...baseCount, startedAt: "2026-09-20T08:00:00Z" })).toBe(false);
    expect(okCount({ ...baseCount, status: "counting" })).toBe(false);
    expect(okCount({ ...submittedCount, submittedAt: "2026-09-20T07:00:00Z" })).toBe(false);
    expect(
      okCount({ ...submittedCount, status: "approved", approvedAt: "2026-09-20T12:00:00Z" }),
    ).toBe(false);
    expect(
      okCount({
        ...submittedCount,
        status: "approved",
        approvedByStaffProfileId: "stf_1",
        approvedAt: "2026-09-20T12:00:00Z",
      }),
    ).toBe(false);
    expect(
      okCount({
        ...submittedCount,
        status: "approved",
        approvedByStaffProfileId: "stf_2",
        approvedAt: "2026-09-20T10:00:00Z",
      }),
    ).toBe(false);
    expect(okCount({ ...baseCount, updatedAt: "2026-09-14T08:00:00Z" })).toBe(false);
    expect(okCount({ ...baseCount, extra: true })).toBe(false);
  });
});

describe("StockCountLineSchema", () => {
  it("accepts count lines with zero and non-zero variance", () => {
    expect(okLine(baseCountLine)).toBe(true);
    expect(
      okLine({ ...baseCountLine, countedQuantity: 18, variance: -2, note: "Two damaged packs" }),
    ).toBe(true);
    expect(
      okLine({ ...baseCountLine, countedQuantity: 23, variance: 3, note: "Extra box on shelf" }),
    ).toBe(true);
  });

  it("rejects bad clientId, mismatched variance, missing note, bad order and extra keys", () => {
    expect(okLine({ ...baseCountLine, clientId: "not-uuid" })).toBe(false);
    expect(okLine({ ...baseCountLine, countedQuantity: 18, variance: 0 })).toBe(false);
    expect(okLine({ ...baseCountLine, countedQuantity: 18, variance: -2, note: null })).toBe(false);
    expect(okLine({ ...baseCountLine, countedQuantity: 18, variance: -2, note: "   " })).toBe(
      false,
    );
    expect(okLine({ ...baseCountLine, createdAt: "2026-09-20T09:00:00Z" })).toBe(false);
    expect(okLine({ ...baseCountLine, extra: 1 })).toBe(false);
  });
});

describe("AssetAuditSchema & AssetAuditLineSchema", () => {
  it("accepts open and closed audits and every audit line result", () => {
    expect(okAudit(baseAudit)).toBe(true);
    expect(okAudit({ ...baseAudit, status: "closed", closedOn: "2026-09-12" })).toBe(true);
    expect(okAuditLine(baseAuditLine)).toBe(true);
    expect(okAuditLine({ ...baseAuditLine, result: "missing", note: "Not in lab" })).toBe(true);
    expect(
      okAuditLine({
        ...baseAuditLine,
        result: "damaged",
        note: "Broken power supply",
        photoFileId: "file_9",
      }),
    ).toBe(true);
    expect(okAuditLine({ ...baseAuditLine, result: "moved", foundLocationText: "Room 204" })).toBe(
      true,
    );
  });

  it("rejects invalid audit closure, missing location or note, bad times and extra keys", () => {
    expect(okAudit({ ...baseAudit, closedOn: "2026-09-12" })).toBe(false);
    expect(okAudit({ ...baseAudit, status: "closed", closedOn: "2026-09-09" })).toBe(false);
    expect(okAudit({ ...baseAudit, updatedAt: "2026-09-09T08:00:00Z" })).toBe(false);
    expect(okAudit({ ...baseAudit, extra: true })).toBe(false);
    expect(okAuditLine({ ...baseAuditLine, result: "moved" })).toBe(false);
    expect(okAuditLine({ ...baseAuditLine, foundLocationText: "Room 204" })).toBe(false);
    expect(okAuditLine({ ...baseAuditLine, result: "missing" })).toBe(false);
    expect(okAuditLine({ ...baseAuditLine, result: "damaged" })).toBe(false);
    expect(okAuditLine({ ...baseAuditLine, extra: "x" })).toBe(false);
  });
});

describe("StockReorderSuggestionSchema", () => {
  const decided = {
    ...baseSuggestion,
    decidedByStaffProfileId: "stf_2",
    decidedAt: "2026-09-15T09:00:00Z",
  };

  it("accepts pending, accepted, edited and rejected suggestions", () => {
    expect(okSuggestion(baseSuggestion)).toBe(true);
    expect(okSuggestion({ ...decided, decision: "accepted" })).toBe(true);
    expect(okSuggestion({ ...decided, decision: "edited", decidedQuantity: 40 })).toBe(true);
    expect(okSuggestion({ ...decided, decision: "rejected" })).toBe(true);
  });

  it("rejects missing decision fields, empty reasons, false aiGenerated and extra keys", () => {
    expect(okSuggestion({ ...decided, decision: "edited" })).toBe(false);
    expect(okSuggestion({ ...decided, decision: "accepted", decidedQuantity: 40 })).toBe(false);
    expect(
      okSuggestion({ ...baseSuggestion, decision: "accepted", decidedAt: "2026-09-15T09:00:00Z" }),
    ).toBe(false);
    expect(
      okSuggestion({ ...decided, decision: "accepted", decidedAt: "2026-09-15T06:00:00Z" }),
    ).toBe(false);
    expect(okSuggestion({ ...baseSuggestion, reasons: [] })).toBe(false);
    expect(okSuggestion({ ...baseSuggestion, aiGenerated: false })).toBe(false);
    expect(okSuggestion({ ...baseSuggestion, extra: 1 })).toBe(false);
  });
});
