import type {
  AssetAudit,
  AssetAuditLine,
  StockCount,
  StockCountLine,
  StockReorderSuggestion,
} from "@nexus/contracts";
import { STAFF_EMPLOYMENTS } from "./hr";
import { STAFF_EMPLOYMENT } from "./ids-stage5-people";
import {
  ASSET,
  ASSET_AUDIT,
  ASSET_AUDIT_LINE,
  INVENTORY_STORE,
  STOCK_COUNT,
  STOCK_COUNT_LINE,
  STOCK_COUNT_LINE_CLIENT,
  STOCK_ITEM,
  STOCK_REORDER_SUGGESTION,
} from "./ids-stage5-stock";
import { INVENTORY_STORES, STOCK_ITEMS, STOCK_LEVELS } from "./inventory";
import { CREATED_AT, UPDATED_AT } from "./tenants";

const stamps = { createdAt: CREATED_AT, updatedAt: UPDATED_AT };

function store(id: string) {
  const row = INVENTORY_STORES.find((candidate) => candidate.id === id);
  if (!row) throw new Error(`Missing inventory store ${id}`);
  return row;
}

function custodian(storeId: string) {
  const id = store(storeId).custodianStaffProfileId;
  if (!id) throw new Error(`Missing custodian for ${storeId}`);
  return id;
}

const countDate = "2026-11-06";
const countStart = "2026-11-06T09:00:00Z";
const countedAt = "2026-11-06T09:30:00Z";
const submittedAt = "2026-11-06T10:00:00Z";
const approvedAt = "2026-11-06T11:00:00Z";
const approver = STAFF_EMPLOYMENTS.find((row) => row.id === STAFF_EMPLOYMENT.lsPriya);
if (!approver) throw new Error("Missing Little Steps count approver");

type CountDetails = Partial<
  Pick<
    StockCount,
    | "startedAt"
    | "submittedAt"
    | "submittedByStaffProfileId"
    | "approvedAt"
    | "approvedByStaffProfileId"
  >
>;

function count(
  id: string,
  storeId: string,
  status: StockCount["status"],
  details: CountDetails = {},
): StockCount {
  return {
    id,
    tenantId: store(storeId).tenantId,
    storeId,
    status,
    scheduledOn: countDate,
    startedAt: null,
    submittedByStaffProfileId: null,
    submittedAt: null,
    approvedByStaffProfileId: null,
    approvedAt: null,
    ...stamps,
    ...details,
  };
}

const lsCount = count(STOCK_COUNT.lsApproved, INVENTORY_STORE.lsMain, "approved", {
  startedAt: countStart,
  submittedByStaffProfileId: custodian(INVENTORY_STORE.lsMain),
  submittedAt,
  approvedByStaffProfileId: approver.staffProfileId,
  approvedAt,
});
const rvCount = count(STOCK_COUNT.rvSubmitted, INVENTORY_STORE.rvNorth, "submitted", {
  startedAt: countStart,
  submittedByStaffProfileId: custodian(INVENTORY_STORE.rvNorth),
  submittedAt,
});
const nbCount = count(STOCK_COUNT.nbCounting, INVENTORY_STORE.nbMain, "counting", {
  startedAt: countStart,
});

export const STOCK_COUNTS: readonly StockCount[] = [
  lsCount,
  rvCount,
  nbCount,
  count(STOCK_COUNT.axPlanned, INVENTORY_STORE.axMain, "planned"),
  count(STOCK_COUNT.hmCancelled, INVENTORY_STORE.hmMain, "cancelled"),
];

function countLine(
  key: keyof typeof STOCK_COUNT_LINE,
  count: StockCount,
  stockItemId: string,
  expectedQuantity: number,
  countedQuantity: number,
  note: string | null = null,
): StockCountLine {
  return {
    id: STOCK_COUNT_LINE[key],
    clientId: STOCK_COUNT_LINE_CLIENT[key],
    tenantId: count.tenantId,
    stockCountId: count.id,
    stockItemId,
    expectedQuantity,
    countedQuantity,
    variance: countedQuantity - expectedQuantity,
    note,
    countedByStaffProfileId: custodian(count.storeId),
    countedAt,
    createdAt: countedAt,
  };
}

export const STOCK_COUNT_LINES: readonly StockCountLine[] = [
  countLine("lsPaint", lsCount, STOCK_ITEM.lsPaint, 8, 7, "One paint pack short on recount."),
  countLine("lsBrush", lsCount, STOCK_ITEM.lsBrush, 16, 16),
  countLine("rvPaper", rvCount, STOCK_ITEM.rvPaper, 8, 8),
  countLine("nbCleaner", nbCount, STOCK_ITEM.nbCleaner, 9, 9),
];

function audit(id: string, storeId: string, status: AssetAudit["status"]): AssetAudit {
  const { tenantId, institutionId } = store(storeId);
  return {
    id,
    tenantId,
    institutionId,
    status,
    startedOn: "2026-11-05",
    closedOn: status === "closed" ? "2026-11-07" : null,
    ...stamps,
  };
}

const lsAudit = audit(ASSET_AUDIT.lsMain, INVENTORY_STORE.lsMain, "closed");
const rvAudit = audit(ASSET_AUDIT.rvMain, INVENTORY_STORE.rvNorth, "open");
const nbAudit = audit(ASSET_AUDIT.nbMain, INVENTORY_STORE.nbMain, "open");
const axAudit = audit(ASSET_AUDIT.axMain, INVENTORY_STORE.axMain, "closed");
const hmAudit = audit(ASSET_AUDIT.hmMain, INVENTORY_STORE.hmMain, "open");

export const ASSET_AUDITS: readonly AssetAudit[] = [lsAudit, rvAudit, nbAudit, axAudit, hmAudit];

function auditLine(
  id: string,
  audit: AssetAudit,
  storeId: string,
  assetId: string,
  result: AssetAuditLine["result"],
  details: Partial<Pick<AssetAuditLine, "note" | "foundLocationText">> = {},
): AssetAuditLine {
  return {
    id,
    tenantId: audit.tenantId,
    assetAuditId: audit.id,
    assetId,
    result,
    foundLocationText: null,
    note: null,
    photoFileId: null,
    checkedByStaffProfileId: custodian(storeId),
    checkedAt: "2026-11-06T09:30:00Z",
    ...details,
  };
}

export const ASSET_AUDIT_LINES: readonly AssetAuditLine[] = [
  auditLine(ASSET_AUDIT_LINE.lsShelf, lsAudit, INVENTORY_STORE.lsMain, ASSET.lsShelf, "found"),
  auditLine(
    ASSET_AUDIT_LINE.rvProjector,
    rvAudit,
    INVENTORY_STORE.rvNorth,
    ASSET.rvProjector,
    "moved",
    { foundLocationText: "South AV Cabinet" },
  ),
  auditLine(ASSET_AUDIT_LINE.nbVan, nbAudit, INVENTORY_STORE.nbMain, ASSET.nbVan, "damaged", {
    note: "Rear door latch needs repair.",
  }),
  auditLine(
    ASSET_AUDIT_LINE.axClassroom,
    axAudit,
    INVENTORY_STORE.axMain,
    ASSET.axClassroom,
    "found",
  ),
  auditLine(
    ASSET_AUDIT_LINE.hmKeyboard,
    hmAudit,
    INVENTORY_STORE.hmMain,
    ASSET.hmKeyboard,
    "missing",
    { note: "Keyboard was absent from the assigned practice room." },
  ),
];

function reorder(
  id: string,
  storeId: string,
  stockItemId: string,
  decision: StockReorderSuggestion["decision"],
  decidedQuantity: number | null = null,
): StockReorderSuggestion {
  const item = STOCK_ITEMS.find((row) => row.id === stockItemId);
  const level = STOCK_LEVELS.find(
    (row) => row.storeId === storeId && row.stockItemId === stockItemId,
  );
  if (!item || !level) throw new Error(`Missing reorder stock for ${storeId} and ${stockItemId}`);
  return {
    id,
    tenantId: level.tenantId,
    storeId,
    stockItemId,
    aiGenerated: true,
    suggestedQuantity: item.reorderQuantity,
    reasons: [
      `On-hand quantity ${level.onHand} is below the reorder level of ${item.reorderLevel}.`,
    ],
    createdAt: "2026-11-07T09:00:00Z",
    decision,
    decidedQuantity,
    decidedByStaffProfileId: decision === "pending" ? null : custodian(storeId),
    decidedAt: decision === "pending" ? null : "2026-11-07T11:00:00Z",
  };
}

export const STOCK_REORDER_SUGGESTIONS: readonly StockReorderSuggestion[] = [
  reorder(STOCK_REORDER_SUGGESTION.lsPaint, INVENTORY_STORE.lsMain, STOCK_ITEM.lsPaint, "pending"),
  reorder(
    STOCK_REORDER_SUGGESTION.rvPaper,
    INVENTORY_STORE.rvNorth,
    STOCK_ITEM.rvPaper,
    "accepted",
  ),
  reorder(
    STOCK_REORDER_SUGGESTION.nbCleaner,
    INVENTORY_STORE.nbMain,
    STOCK_ITEM.nbCleaner,
    "edited",
    15,
  ),
  reorder(
    STOCK_REORDER_SUGGESTION.axPencil,
    INVENTORY_STORE.axMain,
    STOCK_ITEM.axPencil,
    "rejected",
  ),
  reorder(STOCK_REORDER_SUGGESTION.hmCable, INVENTORY_STORE.hmMain, STOCK_ITEM.hmCable, "pending"),
];
