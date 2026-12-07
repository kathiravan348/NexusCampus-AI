import type {
  Asset,
  AssetDepreciation,
  InventoryStore,
  StockItem,
  StockLevel,
  StockMovement,
} from "@nexus/contracts";
import { STAFF_EMPLOYMENTS } from "./hr";
import { STAFF_EMPLOYMENT as STAFF } from "./ids-stage5-people";
import {
  ASSET,
  INVENTORY_STORE,
  STOCK_ITEM,
  STOCK_MOVEMENT,
  STOCK_MOVEMENT_CLIENT,
} from "./ids-stage5-stock";
import { CREATED_AT, INSTITUTIONS, UPDATED_AT } from "./tenants";

const stamps = { createdAt: CREATED_AT, updatedAt: UPDATED_AT };

function employment(id: string) {
  const row = STAFF_EMPLOYMENTS.find((staff) => staff.id === id);
  if (!row) throw new Error(`Missing employment ${id}`);
  return row;
}

function store(id: string, staffId: string, code: string, name: string): InventoryStore {
  const custodian = employment(staffId);
  const institution = INSTITUTIONS.find((row) => row.tenantId === custodian.tenantId);
  if (!institution) throw new Error(`Missing institution for ${custodian.tenantId}`);
  return {
    id,
    tenantId: custodian.tenantId,
    institutionId: institution.id,
    custodianStaffProfileId: custodian.staffProfileId,
    code,
    name,
    active: true,
    ...stamps,
  };
}

const ls = store(INVENTORY_STORE.lsMain, STAFF.lsArjun, "MAIN", "Classroom Supplies");
const rvNorth = store(INVENTORY_STORE.rvNorth, STAFF.rvTom, "NORTH", "North Supply Store");
const rvSouth = store(INVENTORY_STORE.rvSouth, STAFF.rvAmira, "SOUTH", "South Supply Store");
const nb = store(INVENTORY_STORE.nbMain, STAFF.nbElena, "MAIN", "Science and Arts Supplies");
const ax = store(INVENTORY_STORE.axMain, STAFF.axMeena, "MAIN", "Teaching Materials");
const hm = store(INVENTORY_STORE.hmMain, STAFF.hmDaniel, "MAIN", "Music Equipment Store");

export const INVENTORY_STORES: readonly InventoryStore[] = [ls, rvNorth, rvSouth, nb, ax, hm];

function currencyFor(store: InventoryStore) {
  const institution = INSTITUTIONS.find((row) => row.id === store.institutionId);
  if (!institution) throw new Error(`Missing institution ${store.institutionId}`);
  return institution.locale.currency;
}

function item(
  id: string,
  at: InventoryStore,
  sku: string,
  name: string,
  unit: StockItem["unit"],
  unitCost: number,
): StockItem {
  return {
    id,
    tenantId: at.tenantId,
    sku,
    name,
    unit,
    unitCost,
    reorderLevel: 10,
    reorderQuantity: 20,
    currency: currencyFor(at),
    active: true,
    ...stamps,
  };
}

export const STOCK_ITEMS: readonly StockItem[] = [
  item(STOCK_ITEM.lsPaint, ls, "PAINT", "Washable Paint Set", "pack", 18000),
  item(STOCK_ITEM.lsBrush, ls, "BRUSH", "Wide Paint Brush", "each", 6500),
  item(STOCK_ITEM.rvPaper, rvNorth, "PAPER-A4", "A4 Copy Paper", "ream", 450),
  item(STOCK_ITEM.nbCleaner, nb, "CLEANER", "Glassware Detergent", "litre", 1950),
  item(STOCK_ITEM.nbClay, nb, "CLAY", "Pottery Clay", "kg", 290),
  item(STOCK_ITEM.axPencil, ax, "PENCIL", "Exam Pencils", "box", 12500),
  item(STOCK_ITEM.hmCable, hm, "CABLE", "Speaker Cable", "metre", 270),
];

type MovementDetails = Partial<
  Pick<
    StockMovement,
    "kind" | "counterpartStoreId" | "issuedToStaffProfileId" | "reason" | "occurredAt"
  >
>;

function movement(
  key: keyof typeof STOCK_MOVEMENT,
  at: InventoryStore,
  stockItemId: string,
  quantity: number,
  details: MovementDetails = {},
): StockMovement {
  const occurredAt = details.occurredAt ?? "2026-11-02T09:00:00Z";
  if (!at.custodianStaffProfileId) throw new Error(`Missing custodian for ${at.id}`);
  return {
    id: STOCK_MOVEMENT[key],
    clientId: STOCK_MOVEMENT_CLIENT[key],
    tenantId: at.tenantId,
    storeId: at.id,
    stockItemId,
    kind: "receipt",
    quantity,
    counterpartStoreId: null,
    issuedToStaffProfileId: null,
    reason: null,
    recordedByStaffProfileId: at.custodianStaffProfileId,
    ...details,
    occurredAt,
    // These entries were recorded at the time of the movement.
    createdAt: occurredAt,
  };
}

const transferAt = "2026-11-04T09:00:00Z";

export const STOCK_MOVEMENTS: readonly StockMovement[] = [
  movement("lsPaintReceipt", ls, STOCK_ITEM.lsPaint, 8),
  movement("lsBrushReceipt", ls, STOCK_ITEM.lsBrush, 16),
  movement("lsCountCorrection", ls, STOCK_ITEM.lsPaint, -1, {
    kind: "count_correction",
    reason: "Approved stock count found one fewer paint pack.",
    occurredAt: "2026-11-06T11:00:00Z",
  }),
  movement("rvReceipt", rvNorth, STOCK_ITEM.rvPaper, 18),
  movement("rvIssue", rvNorth, STOCK_ITEM.rvPaper, 4, {
    kind: "issue",
    issuedToStaffProfileId: employment(STAFF.rvTom).staffProfileId,
    occurredAt: "2026-11-03T09:00:00Z",
  }),
  movement("rvTransferOut", rvNorth, STOCK_ITEM.rvPaper, 6, {
    kind: "transfer_out",
    counterpartStoreId: rvSouth.id,
    occurredAt: transferAt,
  }),
  movement("rvTransferIn", rvSouth, STOCK_ITEM.rvPaper, 6, {
    kind: "transfer_in",
    counterpartStoreId: rvNorth.id,
    occurredAt: transferAt,
  }),
  movement("nbCleanerReceipt", nb, STOCK_ITEM.nbCleaner, 11),
  movement("nbClayReceipt", nb, STOCK_ITEM.nbClay, 25),
  movement("nbAdjustment", nb, STOCK_ITEM.nbCleaner, -2, {
    kind: "adjustment",
    reason: "Two litres discarded after a container leaked.",
    occurredAt: "2026-11-03T09:00:00Z",
  }),
  movement("axReceipt", ax, STOCK_ITEM.axPencil, 5),
  movement("hmReceipt", hm, STOCK_ITEM.hmCable, 4),
];

function level(at: InventoryStore, stockItemId: string, onHand: number): StockLevel {
  const item = STOCK_ITEMS.find((row) => row.id === stockItemId);
  if (!item) throw new Error(`Missing stock item ${stockItemId}`);
  return {
    tenantId: at.tenantId,
    storeId: at.id,
    stockItemId,
    onHand,
    belowReorder: onHand < item.reorderLevel,
  };
}

export const STOCK_LEVELS: readonly StockLevel[] = [
  level(ls, STOCK_ITEM.lsPaint, 7),
  level(ls, STOCK_ITEM.lsBrush, 16),
  level(rvNorth, STOCK_ITEM.rvPaper, 8),
  level(rvSouth, STOCK_ITEM.rvPaper, 6),
  level(nb, STOCK_ITEM.nbCleaner, 9),
  level(nb, STOCK_ITEM.nbClay, 25),
  level(ax, STOCK_ITEM.axPencil, 5),
  level(hm, STOCK_ITEM.hmCable, 4),
];

type AssetDetails = Pick<
  Asset,
  "tag" | "name" | "category" | "locationText" | "purchaseCost" | "status"
> &
  Partial<Pick<Asset, "disposedOn" | "usefulLifeMonths" | "residualValue">>;

function asset(id: string, at: InventoryStore, details: AssetDetails): Asset {
  return {
    id,
    tenantId: at.tenantId,
    institutionId: at.institutionId,
    custodianStaffProfileId: at.custodianStaffProfileId,
    purchasedOn: "2026-09-05",
    currency: currencyFor(at),
    depreciationMethod: details.usefulLifeMonths ? "straight_line" : "none",
    usefulLifeMonths: null,
    residualValue: 0,
    disposedOn: null,
    photoFileId: null,
    ...details,
    ...stamps,
  };
}

export const ASSETS: readonly Asset[] = [
  asset(ASSET.lsShelf, ls, {
    tag: "LS-SHELF",
    name: "Low Storage Shelf",
    category: "furniture",
    locationText: "Learning Room",
    purchaseCost: 300000,
    status: "in_use",
    usefulLifeMonths: 60,
  }),
  asset(ASSET.rvProjector, rvNorth, {
    tag: "RV-PROJECTOR",
    name: "Classroom Projector",
    category: "it",
    locationText: "North AV Cabinet",
    purchaseCost: 72000,
    status: "in_store",
    usefulLifeMonths: 36,
  }),
  asset(ASSET.rvGoal, rvSouth, {
    tag: "RV-GOAL",
    name: "Portable Training Goal",
    category: "sports",
    locationText: null,
    purchaseCost: 8000,
    status: "disposed",
    disposedOn: "2026-11-03",
  }),
  asset(ASSET.nbCentrifuge, nb, {
    tag: "NB-CENTRIFUGE",
    name: "Bench Centrifuge",
    category: "lab",
    locationText: "Teaching Laboratory",
    purchaseCost: 120000,
    status: "in_use",
    usefulLifeMonths: 60,
  }),
  asset(ASSET.nbVan, nb, {
    tag: "NB-VAN",
    name: "Equipment Van",
    category: "vehicle",
    locationText: "Service Bay",
    purchaseCost: 3600000,
    status: "under_repair",
  }),
  asset(ASSET.axClassroom, ax, {
    tag: "AX-PREFAB",
    name: "Modular Classroom",
    category: "building",
    locationText: "Teaching Annex",
    purchaseCost: 60000000,
    status: "in_use",
    usefulLifeMonths: 120,
  }),
  asset(ASSET.hmKeyboard, hm, {
    tag: "HM-KEYBOARD",
    name: "Portable Keyboard",
    category: "other",
    locationText: "Practice Room",
    purchaseCost: 39000,
    status: "lost",
    usefulLifeMonths: 36,
    residualValue: 3000,
  }),
];

export const ASSET_DEPRECIATIONS: readonly AssetDepreciation[] = ASSETS.flatMap((row) => {
  if (row.depreciationMethod !== "straight_line" || row.usefulLifeMonths === null) return [];
  const { tenantId, id, purchaseCost, residualValue, currency } = row;
  const accumulated = Math.round(((purchaseCost - residualValue) * 2) / row.usefulLifeMonths);
  return [
    {
      tenantId,
      assetId: id,
      asOf: "2026-11-05",
      purchaseCost,
      residualValue,
      accumulated,
      bookValue: purchaseCost - accumulated,
      currency,
    },
  ];
});
