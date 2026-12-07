/** Stable M57 IDs shared by stock, procurement, facilities and lab fixtures (D16). */

export const INVENTORY_STORE = {
  lsMain: "store-ls-main",
  rvNorth: "store-rv-north",
  rvSouth: "store-rv-south",
  nbMain: "store-nb-main",
  axMain: "store-ax-main",
  hmMain: "store-hm-main",
} as const;

export const STOCK_ITEM = {
  lsPaint: "item-ls-paint",
  lsBrush: "item-ls-brush",
  rvPaper: "item-rv-paper",
  nbCleaner: "item-nb-cleaner",
  nbClay: "item-nb-clay",
  axPencil: "item-ax-pencil",
  hmCable: "item-hm-cable",
} as const;

export const STOCK_MOVEMENT = {
  lsPaintReceipt: "move-ls-paint-receipt",
  lsBrushReceipt: "move-ls-brush-receipt",
  lsCountCorrection: "move-ls-count-correction",
  rvReceipt: "move-rv-receipt",
  rvIssue: "move-rv-issue",
  rvTransferOut: "move-rv-transfer-out",
  rvTransferIn: "move-rv-transfer-in",
  nbCleanerReceipt: "move-nb-cleaner-receipt",
  nbClayReceipt: "move-nb-clay-receipt",
  nbAdjustment: "move-nb-adjustment",
  axReceipt: "move-ax-receipt",
  hmReceipt: "move-hm-receipt",
} as const;

export const STOCK_MOVEMENT_CLIENT = {
  lsPaintReceipt: "10000000-0000-4000-8000-000000000001",
  lsBrushReceipt: "10000000-0000-4000-8000-000000000002",
  lsCountCorrection: "10000000-0000-4000-8000-000000000003",
  rvReceipt: "10000000-0000-4000-8000-000000000004",
  rvIssue: "10000000-0000-4000-8000-000000000005",
  rvTransferOut: "10000000-0000-4000-8000-000000000006",
  rvTransferIn: "10000000-0000-4000-8000-000000000007",
  nbCleanerReceipt: "10000000-0000-4000-8000-000000000008",
  nbClayReceipt: "10000000-0000-4000-8000-000000000009",
  nbAdjustment: "10000000-0000-4000-8000-00000000000a",
  axReceipt: "10000000-0000-4000-8000-00000000000b",
  hmReceipt: "10000000-0000-4000-8000-00000000000c",
} as const satisfies Record<keyof typeof STOCK_MOVEMENT, string>;

export const ASSET = {
  lsShelf: "asset-ls-shelf",
  rvProjector: "asset-rv-projector",
  rvGoal: "asset-rv-goal",
  nbCentrifuge: "asset-nb-centrifuge",
  nbVan: "asset-nb-van",
  axClassroom: "asset-ax-classroom",
  hmKeyboard: "asset-hm-keyboard",
} as const;

export const STOCK_COUNT = {
  lsApproved: "count-ls-approved",
  rvSubmitted: "count-rv-submitted",
  nbCounting: "count-nb-counting",
  axPlanned: "count-ax-planned",
  hmCancelled: "count-hm-cancelled",
} as const;

export const STOCK_COUNT_LINE = {
  lsPaint: "count-line-ls-paint",
  lsBrush: "count-line-ls-brush",
  rvPaper: "count-line-rv-paper",
  nbCleaner: "count-line-nb-cleaner",
} as const;

export const STOCK_COUNT_LINE_CLIENT = {
  lsPaint: "20000000-0000-4000-8000-000000000001",
  lsBrush: "20000000-0000-4000-8000-000000000002",
  rvPaper: "20000000-0000-4000-8000-000000000003",
  nbCleaner: "20000000-0000-4000-8000-000000000004",
} as const satisfies Record<keyof typeof STOCK_COUNT_LINE, string>;

export const ASSET_AUDIT = {
  lsMain: "audit-ls-main",
  rvMain: "audit-rv-main",
  nbMain: "audit-nb-main",
  axMain: "audit-ax-main",
  hmMain: "audit-hm-main",
} as const;

export const ASSET_AUDIT_LINE = {
  lsShelf: "audit-line-ls-shelf",
  rvProjector: "audit-line-rv-projector",
  nbVan: "audit-line-nb-van",
  axClassroom: "audit-line-ax-classroom",
  hmKeyboard: "audit-line-hm-keyboard",
} as const;

export const STOCK_REORDER_SUGGESTION = {
  lsPaint: "reorder-ls-paint",
  rvPaper: "reorder-rv-paper",
  nbCleaner: "reorder-nb-cleaner",
  axPencil: "reorder-ax-pencil",
  hmCable: "reorder-hm-cable",
} as const;
