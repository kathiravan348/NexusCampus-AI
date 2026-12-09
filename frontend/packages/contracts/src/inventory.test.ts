import { describe, expect, it } from "vitest";
import {
  AssetDepreciationSchema,
  AssetSchema,
  AssetStatusInputSchema,
  InventoryStoreSchema,
  StockItemSchema,
  StockLevelSchema,
  StockMovementInputSchema,
  StockMovementSchema,
} from "./inventory";

describe("inventory write contracts", () => {
  const input = {
    clientId: "550e8400-e29b-41d4-a716-446655440001",
    storeId: "ist_main",
    stockItemId: "sti_a4",
    kind: "receipt",
    quantity: 1_000_000,
    counterpartStoreId: null,
    issuedToStaffProfileId: null,
    reason: null,
    occurredAt: "2026-09-03T10:00:00Z",
  };

  it("accepts a bounded movement and rejects invalid quantities and server fields", () => {
    expect(StockMovementInputSchema.parse(input)).toEqual(input);
    expect(StockMovementInputSchema.safeParse({ ...input, quantity: 1_000_001 }).success).toBe(
      false,
    );
    expect(StockMovementInputSchema.safeParse({ ...input, quantity: 0 }).success).toBe(false);
    expect(StockMovementInputSchema.safeParse({ ...input, tenantId: "ten_other" }).success).toBe(
      false,
    );
  });

  it("requires a disposal date exactly when the asset is disposed", () => {
    expect(
      AssetStatusInputSchema.safeParse({ status: "disposed", disposedOn: "2026-09-03" }).success,
    ).toBe(true);
    expect(AssetStatusInputSchema.safeParse({ status: "disposed", disposedOn: null }).success).toBe(
      false,
    );
    expect(
      AssetStatusInputSchema.safeParse({ status: "lost", disposedOn: "2026-09-03" }).success,
    ).toBe(false);
  });
});

const CREATED = "2026-09-01T08:00:00Z";
const UPDATED = "2026-09-02T09:30:00Z";

const store = {
  id: "ist_main",
  tenantId: "tnt_nb",
  institutionId: "ins_nb",
  name: "Central Stationery Store",
  code: "MAIN-01",
  custodianStaffProfileId: "rpr_staff_ops",
  active: true,
  createdAt: CREATED,
  updatedAt: UPDATED,
};

const stockItem = {
  id: "sti_a4",
  tenantId: "tnt_nb",
  sku: "PAPER-A4-500",
  name: "A4 Copy Paper (500 sheets)",
  unit: "ream" as const,
  reorderLevel: 20,
  reorderQuantity: 50,
  unitCost: 34500,
  currency: "INR",
  active: true,
  createdAt: CREATED,
  updatedAt: UPDATED,
};

const movement = {
  id: "smv_1",
  clientId: "550e8400-e29b-41d4-a716-446655440001",
  tenantId: "tnt_nb",
  storeId: "ist_main",
  stockItemId: "sti_a4",
  kind: "receipt" as const,
  quantity: 40,
  counterpartStoreId: null,
  issuedToStaffProfileId: null,
  reason: null,
  recordedByStaffProfileId: "rpr_staff_ops",
  occurredAt: "2026-09-03T10:00:00Z",
  createdAt: "2026-09-03T10:05:00Z",
};

const stockLevel = {
  tenantId: "tnt_nb",
  storeId: "ist_main",
  stockItemId: "sti_a4",
  onHand: 18,
  belowReorder: true,
};

const asset = {
  id: "ast_proj_1",
  tenantId: "tnt_nb",
  institutionId: "ins_nb",
  tag: "NB-IT-0042",
  name: "Classroom Laser Projector",
  category: "it" as const,
  locationText: "Block B, Room 204",
  custodianStaffProfileId: "rpr_staff_it",
  purchasedOn: "2024-04-01",
  purchaseCost: 6500000,
  currency: "INR",
  depreciationMethod: "straight_line" as const,
  usefulLifeMonths: 60,
  residualValue: 500000,
  status: "in_use" as const,
  disposedOn: null,
  photoFileId: "fil_ast_proj_1",
  createdAt: CREATED,
  updatedAt: UPDATED,
};

const depreciation = {
  tenantId: "tnt_nb",
  assetId: "ast_proj_1",
  asOf: "2026-09-01",
  purchaseCost: 6500000,
  residualValue: 500000,
  accumulated: 2900000,
  bookValue: 3600000,
  currency: "INR",
};

describe("InventoryStoreSchema", () => {
  it("accepts a valid store", () => {
    expect(InventoryStoreSchema.parse(store)).toEqual(store);
    expect(InventoryStoreSchema.parse({ ...store, custodianStaffProfileId: null }).id).toBe(
      "ist_main",
    );
  });

  it("rejects extra keys, bad store codes and reversed timestamps", () => {
    expect(() => InventoryStoreSchema.parse({ ...store, extra: 1 })).toThrow();
    expect(() => InventoryStoreSchema.parse({ ...store, code: "main_01" })).toThrow();
    expect(() => InventoryStoreSchema.parse({ ...store, code: "A" })).toThrow();
    expect(() =>
      InventoryStoreSchema.parse({ ...store, updatedAt: "2026-08-31T23:59:59Z" }),
    ).toThrow();
  });
});

describe("StockItemSchema", () => {
  it("accepts a valid stock item", () => {
    expect(StockItemSchema.parse(stockItem)).toEqual(stockItem);
  });

  it("rejects extra keys, bad SKUs, negative costs and reversed timestamps", () => {
    expect(() => StockItemSchema.parse({ ...stockItem, extra: true })).toThrow();
    expect(() => StockItemSchema.parse({ ...stockItem, sku: "paper a4" })).toThrow();
    expect(() => StockItemSchema.parse({ ...stockItem, sku: "X" })).toThrow();
    expect(() => StockItemSchema.parse({ ...stockItem, unitCost: -1 })).toThrow();
    expect(() => StockItemSchema.parse({ ...stockItem, reorderLevel: -1 })).toThrow();
    expect(() =>
      StockItemSchema.parse({ ...stockItem, updatedAt: "2026-08-31T00:00:00Z" }),
    ).toThrow();
  });
});

describe("StockMovementSchema", () => {
  it("accepts every movement kind including a transfer pair", () => {
    const valid = [
      movement,
      {
        ...movement,
        id: "smv_2",
        clientId: "550e8400-e29b-41d4-a716-446655440002",
        kind: "issue",
        quantity: 5,
        issuedToStaffProfileId: "rpr_teacher_1",
      },
      {
        ...movement,
        id: "smv_3",
        clientId: "550e8400-e29b-41d4-a716-446655440003",
        kind: "transfer_out",
        quantity: 10,
        counterpartStoreId: "ist_lab",
      },
      {
        ...movement,
        id: "smv_4",
        clientId: "550e8400-e29b-41d4-a716-446655440004",
        storeId: "ist_lab",
        kind: "transfer_in",
        quantity: 10,
        counterpartStoreId: "ist_main",
      },
      {
        ...movement,
        id: "smv_5",
        clientId: "550e8400-e29b-41d4-a716-446655440005",
        kind: "adjustment",
        quantity: -2,
        reason: "Water-damaged reams discarded",
      },
      {
        ...movement,
        id: "smv_6",
        clientId: "550e8400-e29b-41d4-a716-446655440006",
        kind: "count_correction",
        quantity: 3,
        reason: "Quarterly physical stock count variance",
      },
    ];
    for (const row of valid) {
      expect(StockMovementSchema.parse(row)).toEqual(row);
    }
  });

  it("rejects invalid transfers, quantities, reasons, issuers, timestamps and extra keys", () => {
    const invalid = [
      { ...movement, extra: 1 },
      { ...movement, kind: "transfer_out" },
      { ...movement, kind: "transfer_in", counterpartStoreId: "ist_main" },
      { ...movement, counterpartStoreId: "ist_lab" },
      { ...movement, kind: "issue", quantity: 0 },
      { ...movement, kind: "issue", quantity: -3 },
      { ...movement, kind: "adjustment", quantity: 0, reason: "Zero adjustment" },
      { ...movement, kind: "adjustment", quantity: -1 },
      { ...movement, kind: "count_correction", quantity: 2, reason: "   " },
      { ...movement, issuedToStaffProfileId: "rpr_teacher_1" },
      { ...movement, createdAt: "2026-09-03T09:59:59Z" },
    ];
    for (const row of invalid) {
      expect(() => StockMovementSchema.parse(row)).toThrow();
    }
  });
});

describe("StockLevelSchema", () => {
  it("accepts a stock level and rejects extra keys", () => {
    expect(StockLevelSchema.parse(stockLevel)).toEqual(stockLevel);
    expect(() => StockLevelSchema.parse({ ...stockLevel, extra: 1 })).toThrow();
  });
});

describe("AssetSchema and AssetDepreciationSchema", () => {
  it("accepts a straight-line asset, its depreciation and a disposed asset", () => {
    expect(AssetSchema.parse(asset)).toEqual(asset);
    expect(AssetDepreciationSchema.parse(depreciation)).toEqual(depreciation);

    const disposed = {
      ...asset,
      id: "ast_desk_9",
      tag: "NB-FURN-009",
      name: "Lab Workbench",
      category: "furniture" as const,
      depreciationMethod: "none" as const,
      usefulLifeMonths: null,
      residualValue: 0,
      status: "disposed" as const,
      disposedOn: "2026-08-20",
      photoFileId: null,
    };
    expect(AssetSchema.parse(disposed)).toEqual(disposed);
  });

  it("rejects invalid asset fields, lifecycles, values, timestamps and extra keys", () => {
    const invalid = [
      { ...asset, extra: true },
      { ...asset, tag: "nb-it-1" },
      { ...asset, depreciationMethod: "none", usefulLifeMonths: 36 },
      { ...asset, usefulLifeMonths: null },
      { ...asset, residualValue: 6500001 },
      { ...asset, status: "in_use", disposedOn: "2026-09-01" },
      { ...asset, status: "disposed", disposedOn: null },
      { ...asset, status: "disposed", disposedOn: "2024-03-31" },
      { ...asset, updatedAt: "2026-08-31T00:00:00Z" },
    ];
    for (const row of invalid) {
      expect(() => AssetSchema.parse(row)).toThrow();
    }
  });

  it("rejects mismatched depreciation book value, value below residual and extra keys", () => {
    const invalid = [
      { ...depreciation, extra: 1 },
      { ...depreciation, bookValue: 3500000 },
      { ...depreciation, accumulated: 6100000, bookValue: 400000 },
      { ...depreciation, residualValue: 6500001 },
    ];
    for (const row of invalid) {
      expect(() => AssetDepreciationSchema.parse(row)).toThrow();
    }
  });
});
