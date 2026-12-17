import { WALLET_SOURCE_REF } from "./ids-stage6-wallet";

/** Stable M55 fixture IDs (D16). Wallet orders use the ledger's source references. */
export const SHOP_PRODUCT = {
  lsPolo: "sp-ls-polo",
  lsBrush: "sp-ls-brush",
  lsApron: "sp-ls-apron",
  rvWorkbook: "sp-rv-workbook",
  rvPaper: "sp-rv-paper",
  rvCap: "sp-rv-cap",
  nbStudioKit: "sp-nb-studio-kit",
  nbClay: "sp-nb-clay",
  nbPortfolio: "sp-nb-portfolio",
  axExamGuide: "sp-ax-exam-guide",
  axPencils: "sp-ax-pencils",
  axFolder: "sp-ax-folder",
  hmMusicBook: "sp-hm-music-book",
  hmCable: "sp-hm-cable",
  hmBag: "sp-hm-bag",
} as const;

export const SHOP_VARIANT = {
  lsPoloSmall: "sv-ls-polo-small",
  lsPoloMedium: "sv-ls-polo-medium",
  lsBrushSingle: "sv-ls-brush-single",
  lsBrushPair: "sv-ls-brush-pair",
  lsApronRed: "sv-ls-apron-red",
  rvWorkbookBookOne: "sv-rv-workbook-one",
  rvWorkbookBookTwo: "sv-rv-workbook-two",
  rvPaperReam: "sv-rv-paper-ream",
  rvPaperCase: "sv-rv-paper-case",
  rvCapNavy: "sv-rv-cap-navy",
  nbKitStarter: "sv-nb-kit-starter",
  nbKitExtended: "sv-nb-kit-extended",
  nbClayOneKg: "sv-nb-clay-one-kg",
  nbClayTwoKg: "sv-nb-clay-two-kg",
  nbPortfolioA3: "sv-nb-portfolio-a3",
  axGuideFoundation: "sv-ax-guide-foundation",
  axGuideAdvanced: "sv-ax-guide-advanced",
  axPencilsBox: "sv-ax-pencils-box",
  axPencilsTwin: "sv-ax-pencils-twin",
  axFolderA4: "sv-ax-folder-a4",
  hmBookBeginner: "sv-hm-book-beginner",
  hmBookIntermediate: "sv-hm-book-intermediate",
  hmCableShort: "sv-hm-cable-short",
  hmCableLong: "sv-hm-cable-long",
  hmBagCanvas: "sv-hm-bag-canvas",
} as const;

export const SHOP_ORDER = {
  lsWallet: WALLET_SOURCE_REF.lsStore,
  rvWallet: WALLET_SOURCE_REF.rvStore,
  nbWallet: WALLET_SOURCE_REF.nbStore,
  axWallet: WALLET_SOURCE_REF.axStore,
  hmWallet: WALLET_SOURCE_REF.hmStore,
  lsOnline: "so-ls-online",
  rvCollection: "so-rv-collection",
} as const;

export const SHOP_SALE = {
  ls: "ss-ls-cash",
  rv: "ss-rv-cash",
  nb: "ss-nb-cash",
  ax: "ss-ax-cash",
  hm: "ss-hm-cash",
  lsReturn: "ss-ls-return",
} as const;

export const RESTOCK_SUGGESTION = {
  rvPending: "rsg-rv-pending",
  axAccepted: "rsg-ax-accepted",
  lsEdited: "rsg-ls-edited",
  nbRejected: "rsg-nb-rejected",
} as const;
