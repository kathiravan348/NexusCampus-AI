import * as C from "@nexus/contracts";
import { expect, it } from "vitest";
import { ACADEMIC_CALENDARS } from "./calendars";
import { STAFF_EMPLOYMENTS } from "./hr";
import { TENANT } from "./ids";
import * as A from "./inventory-audits";
import * as I from "./inventory";
import { ROLE_PROFILES } from "./role-profiles";
import { CAMPUSES, DEMO_TENANTS, INSTITUTIONS } from "./tenants";

type TenantRow = { tenantId: string; id: string };
type Parser = { safeParse(value: unknown): { error?: unknown } };

const sets: [string, Parser, readonly { tenantId: string; id?: string }[]][] = [
  ["stores", C.InventoryStoreSchema, I.INVENTORY_STORES],
  ["items", C.StockItemSchema, I.STOCK_ITEMS],
  ["movements", C.StockMovementSchema, I.STOCK_MOVEMENTS],
  ["levels", C.StockLevelSchema, I.STOCK_LEVELS],
  ["assets", C.AssetSchema, I.ASSETS],
  ["depreciations", C.AssetDepreciationSchema, I.ASSET_DEPRECIATIONS],
  ["counts", C.StockCountSchema, A.STOCK_COUNTS],
  ["count lines", C.StockCountLineSchema, A.STOCK_COUNT_LINES],
  ["audits", C.AssetAuditSchema, A.ASSET_AUDITS],
  ["audit lines", C.AssetAuditLineSchema, A.ASSET_AUDIT_LINES],
  ["reorder suggestions", C.StockReorderSuggestionSchema, A.STOCK_REORDER_SUGGESTIONS],
];

function ref<T extends TenantRow>(rows: readonly T[], id: string, tenantId: string): T {
  const row = rows.find((candidate) => candidate.id === id && candidate.tenantId === tenantId);
  if (!row) throw new Error(`Missing fixture reference ${id} in ${tenantId}`);
  return row;
}

function staffRef(id: string | null, tenantId: string) {
  if (id === null) return;
  const profile = ref(ROLE_PROFILES, id, tenantId);
  expect(profile.kind).toBe("staff");
  ref(INSTITUTIONS, profile.institutionId, tenantId);
  if (profile.campusId) {
    expect(ref(CAMPUSES, profile.campusId, tenantId).institutionId).toBe(profile.institutionId);
  }
  expect(
    STAFF_EMPLOYMENTS.some((row) => row.staffProfileId === id && row.tenantId === tenantId),
  ).toBe(true);
}

function unique(keys: readonly string[]) {
  expect(new Set(keys).size).toBe(keys.length);
}

function covers<T, K extends keyof T>(rows: readonly T[], key: K, expected: readonly T[K][]) {
  expect(new Set(rows.map((row) => row[key]))).toEqual(new Set(expected));
}

function datesInYear(tenantId: string, ...values: (string | null)[]) {
  const calendar = ACADEMIC_CALENDARS.find((row) => row.tenantId === tenantId);
  if (!calendar) throw new Error(`Missing calendar for ${tenantId}`);
  for (const value of values) {
    if (value === null) continue;
    const date = value.slice(0, 10);
    expect(date >= calendar.startsOn && date <= calendar.endsOn, `${tenantId}: ${date}`).toBe(true);
  }
}

it.each(sets)("%s parse and have unique IDs where present", (name, schema, rows) => {
  expect(rows.length).toBeGreaterThan(0);
  unique(rows.flatMap((row) => (row.id === undefined ? [] : [row.id])));
  for (const row of rows) {
    expect(DEMO_TENANTS.some((tenant) => tenant.tenantId === row.tenantId)).toBe(true);
    expect(schema.safeParse(row).error, row.id ?? name).toBeUndefined();
    expect(JSON.stringify(row), row.id ?? name).not.toMatch(/(?:[a-z][a-z\d+.-]*:\/\/|www\.|@)/i);
  }
});

it("covers the demo tenants and inventory variants", () => {
  for (const [name, , rows] of sets) {
    if (name === "count lines") continue;
    expect(new Set(rows.map((row) => row.tenantId))).toEqual(new Set(Object.values(TENANT)));
  }
  covers(I.STOCK_ITEMS, "unit", C.StockUnitSchema.options);
  covers(I.STOCK_MOVEMENTS, "kind", C.StockMovementKindSchema.options);
  covers(I.ASSETS, "category", C.AssetCategorySchema.options);
  covers(I.ASSETS, "status", C.AssetStatusSchema.options);
  covers(A.STOCK_COUNTS, "status", C.StockCountStatusSchema.options);
  covers(A.ASSET_AUDITS, "status", C.AssetAuditStatusSchema.options);
  covers(A.ASSET_AUDIT_LINES, "result", C.AssetAuditResultSchema.options);
  covers(A.STOCK_REORDER_SUGGESTIONS, "decision", C.StockReorderDecisionSchema.options);
});

it("links stores, items and movements within each tenant", () => {
  unique(I.STOCK_MOVEMENTS.map((row) => row.clientId));
  for (const store of I.INVENTORY_STORES) {
    ref(INSTITUTIONS, store.institutionId, store.tenantId);
    staffRef(store.custodianStaffProfileId, store.tenantId);
  }
  for (const item of I.STOCK_ITEMS) {
    const institution = INSTITUTIONS.find((row) => row.tenantId === item.tenantId);
    expect(item.currency).toBe(institution?.locale.currency);
  }
  for (const movement of I.STOCK_MOVEMENTS) {
    const { tenantId, storeId, stockItemId, counterpartStoreId } = movement;
    ref(I.INVENTORY_STORES, storeId, tenantId);
    ref(I.STOCK_ITEMS, stockItemId, tenantId);
    if (counterpartStoreId) ref(I.INVENTORY_STORES, counterpartStoreId, tenantId);
    if (movement.kind === "issue") expect(movement.issuedToStaffProfileId).not.toBeNull();
    staffRef(movement.issuedToStaffProfileId, tenantId);
    staffRef(movement.recordedByStaffProfileId, tenantId);
    datesInYear(tenantId, movement.occurredAt);
  }
});

it("pairs the Riverside transfer and reconciles every store and item balance", () => {
  const outgoing = I.STOCK_MOVEMENTS.filter((row) => row.kind === "transfer_out");
  const incoming = I.STOCK_MOVEMENTS.filter((row) => row.kind === "transfer_in");
  expect(outgoing).toHaveLength(1);
  expect(incoming).toHaveLength(1);
  const [transfer] = outgoing;
  expect(transfer?.tenantId).toBe(TENANT.riverside);
  expect(incoming[0]).toMatchObject({
    tenantId: TENANT.riverside,
    storeId: transfer?.counterpartStoreId,
    counterpartStoreId: transfer?.storeId,
    stockItemId: transfer?.stockItemId,
    quantity: transfer?.quantity,
    occurredAt: transfer?.occurredAt,
  });

  const balanceKey = (row: C.StockLevel | C.StockMovement) =>
    `${row.tenantId}:${row.storeId}:${row.stockItemId}`;
  const balances = new Map<string, number>();
  for (const movement of I.STOCK_MOVEMENTS) {
    const key = balanceKey(movement);
    const sign = movement.kind === "issue" || movement.kind === "transfer_out" ? -1 : 1;
    balances.set(key, (balances.get(key) ?? 0) + sign * movement.quantity);
  }
  unique(I.STOCK_LEVELS.map(balanceKey));
  expect(I.STOCK_LEVELS).toHaveLength(balances.size);
  for (const level of I.STOCK_LEVELS) {
    ref(I.INVENTORY_STORES, level.storeId, level.tenantId);
    const item = ref(I.STOCK_ITEMS, level.stockItemId, level.tenantId);
    expect(level.onHand).toBe(balances.get(balanceKey(level)));
    expect(level.belowReorder).toBe(level.onHand < item.reorderLevel);
  }
});

it("links assets and their straight-line depreciation within each tenant", () => {
  unique(I.ASSET_DEPRECIATIONS.map((row) => `${row.assetId}:${row.asOf}`));
  expect(I.ASSETS.filter((row) => row.status === "disposed")).toHaveLength(1);
  for (const asset of I.ASSETS) {
    const institution = ref(INSTITUTIONS, asset.institutionId, asset.tenantId);
    expect(asset.currency).toBe(institution.locale.currency);
    staffRef(asset.custodianStaffProfileId, asset.tenantId);
    expect(asset.photoFileId).toBeNull();
    datesInYear(asset.tenantId, asset.purchasedOn, asset.disposedOn);
  }
  for (const dep of I.ASSET_DEPRECIATIONS) {
    const asset = ref(I.ASSETS, dep.assetId, dep.tenantId);
    expect(asset.depreciationMethod).toBe("straight_line");
    expect(dep).toMatchObject({
      purchaseCost: asset.purchaseCost,
      residualValue: asset.residualValue,
      currency: asset.currency,
      bookValue: asset.purchaseCost - dep.accumulated,
    });
    datesInYear(dep.tenantId, dep.asOf);
  }
});

it("links stock counts, lines and approval corrections", () => {
  unique(A.STOCK_COUNT_LINES.map((row) => row.clientId));
  for (const count of A.STOCK_COUNTS) {
    ref(I.INVENTORY_STORES, count.storeId, count.tenantId);
    staffRef(count.submittedByStaffProfileId, count.tenantId);
    staffRef(count.approvedByStaffProfileId, count.tenantId);
    if (count.status === "approved") {
      expect(count.approvedByStaffProfileId).not.toBe(count.submittedByStaffProfileId);
    }
    datesInYear(
      count.tenantId,
      count.scheduledOn,
      count.startedAt,
      count.submittedAt,
      count.approvedAt,
    );
  }
  expect(A.STOCK_COUNT_LINES.some((row) => row.variance === 0)).toBe(true);
  expect(A.STOCK_COUNT_LINES.some((row) => row.variance !== 0 && row.note !== null)).toBe(true);
  for (const line of A.STOCK_COUNT_LINES) {
    const { tenantId, stockItemId } = line;
    const count = ref(A.STOCK_COUNTS, line.stockCountId, tenantId);
    ref(I.STOCK_ITEMS, stockItemId, tenantId);
    staffRef(line.countedByStaffProfileId, tenantId);
    datesInYear(tenantId, line.countedAt);
    if (count.status === "approved" && line.variance !== 0) {
      expect(I.STOCK_MOVEMENTS).toContainEqual(
        expect.objectContaining({
          tenantId,
          storeId: count.storeId,
          stockItemId,
          kind: "count_correction",
          quantity: line.variance,
          occurredAt: count.approvedAt,
        }),
      );
    }
  }
});

it("links asset audits, lines and reorder decisions within each tenant", () => {
  for (const audit of A.ASSET_AUDITS) {
    ref(INSTITUTIONS, audit.institutionId, audit.tenantId);
    datesInYear(audit.tenantId, audit.startedOn, audit.closedOn);
  }
  for (const line of A.ASSET_AUDIT_LINES) {
    const audit = ref(A.ASSET_AUDITS, line.assetAuditId, line.tenantId);
    const asset = ref(I.ASSETS, line.assetId, line.tenantId);
    expect(asset.institutionId).toBe(audit.institutionId);
    expect(line.photoFileId).toBeNull();
    staffRef(line.checkedByStaffProfileId, line.tenantId);
    datesInYear(line.tenantId, line.checkedAt);
  }
  for (const suggestion of A.STOCK_REORDER_SUGGESTIONS) {
    const { storeId, stockItemId, tenantId } = suggestion;
    ref(I.INVENTORY_STORES, storeId, tenantId);
    const item = ref(I.STOCK_ITEMS, stockItemId, tenantId);
    const level = I.STOCK_LEVELS.find(
      (row) =>
        row.tenantId === tenantId && row.storeId === storeId && row.stockItemId === stockItemId,
    );
    expect(level?.belowReorder).toBe(true);
    expect(suggestion.suggestedQuantity).toBe(item.reorderQuantity);
    staffRef(suggestion.decidedByStaffProfileId, tenantId);
    datesInYear(tenantId, suggestion.createdAt, suggestion.decidedAt);
  }
});
