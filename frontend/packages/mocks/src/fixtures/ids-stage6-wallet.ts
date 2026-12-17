/** Stable M56 fixture IDs (D16, NEX-540). */

export const CAMPUS_CARD = {
  lsKavya: "cc-ls-kavya",
  lsRohan: "cc-ls-rohan",
  lsArjun: "cc-ls-arjun",
  rvOliver: "cc-rv-oliver",
  rvMia: "cc-rv-mia",
  rvTom: "cc-rv-tom",
  rvHelen: "cc-rv-helen",
  nbJordan: "cc-nb-jordan",
  nbSofia: "cc-nb-sofia",
  nbRobert: "cc-nb-robert",
  axVijay: "cc-ax-vijay",
  axDivya: "cc-ax-divya",
  axKarthik: "cc-ax-karthik",
  hmEthan: "cc-hm-ethan",
  hmChloe: "cc-hm-chloe",
  hmWeiLing: "cc-hm-weiling",
} as const;

export const WALLET = {
  lsKavya: "wl-ls-kavya",
  lsRohan: "wl-ls-rohan",
  lsArjun: "wl-ls-arjun",
  rvOliver: "wl-rv-oliver",
  rvMia: "wl-rv-mia",
  rvTom: "wl-rv-tom",
  rvHelen: "wl-rv-helen",
  nbJordan: "wl-nb-jordan",
  nbSofia: "wl-nb-sofia",
  nbRobert: "wl-nb-robert",
  axVijay: "wl-ax-vijay",
  axDivya: "wl-ax-divya",
  axKarthik: "wl-ax-karthik",
  hmEthan: "wl-hm-ethan",
  hmChloe: "wl-hm-chloe",
  hmWeiLing: "wl-hm-weiling",
} as const;

export const WALLET_ENTRY = {
  lsKavyaCredit: "we-ls-kavya-credit",
  lsRohanCredit: "we-ls-rohan-credit",
  lsArjunCredit: "we-ls-arjun-credit",
  rvOliverCredit: "we-rv-oliver-credit",
  rvMiaCredit: "we-rv-mia-credit",
  rvTomCredit: "we-rv-tom-credit",
  rvHelenCredit: "we-rv-helen-credit",
  nbJordanCredit: "we-nb-jordan-credit",
  nbSofiaCredit: "we-nb-sofia-credit",
  nbRobertCredit: "we-nb-robert-credit",
  axVijayCredit: "we-ax-vijay-credit",
  axDivyaCredit: "we-ax-divya-credit",
  axKarthikCredit: "we-ax-karthik-credit",
  hmEthanCredit: "we-hm-ethan-credit",
  hmChloeCredit: "we-hm-chloe-credit",
  hmWeiLingCredit: "we-hm-weiling-credit",
  lsCanteen: "we-ls-canteen",
  lsStore: "we-ls-store",
  rvCanteen: "we-rv-canteen",
  rvStore: "we-rv-store",
  nbCanteen: "we-nb-canteen",
  nbStore: "we-nb-store",
  axCanteen: "we-ax-canteen",
  axStore: "we-ax-store",
  hmCanteen: "we-hm-canteen",
  hmStore: "we-hm-store",
  lsStoreReversal: "we-ls-store-reversal",
  rvMiaReversal: "we-rv-mia-reversal",
  nbCanteenRefund: "we-nb-canteen-refund",
  rvTransferOut: "we-rv-transfer-out",
  rvTransferIn: "we-rv-transfer-in",
} as const;

export const TOP_UP = {
  lsKavya: "tu-ls-kavya",
  lsRohan: "tu-ls-rohan",
  rvHelen: "tu-rv-helen",
  rvMia: "tu-rv-mia",
} as const;

export const SPENDING_LIMIT = {
  lsKavya: "sl-ls-kavya",
  rvOliver: "sl-rv-oliver",
  nbJordan: "sl-nb-jordan",
  axVijay: "sl-ax-vijay",
  hmEthan: "sl-hm-ethan",
} as const;

export const ACCESS_TAP = {
  lsKavyaGranted: "at-ls-kavya-granted",
  lsRohanLost: "at-ls-rohan-lost",
  rvOliverLate: "at-rv-oliver-late",
  rvMiaBlocked: "at-rv-mia-blocked",
  nbSofiaExpired: "at-nb-sofia-expired",
  axKarthikGranted: "at-ax-karthik-granted",
  hmChloeUnknown: "at-hm-chloe-unknown",
} as const;

/** Shared with the M54 POS sale and M55 store order fixtures. */
export const WALLET_SOURCE_REF = {
  lsCanteen: "pos-ls-wallet",
  lsStore: "so-ls-wallet",
  rvCanteen: "pos-rv-wallet",
  rvStore: "so-rv-wallet",
  nbCanteen: "pos-nb-wallet",
  nbStore: "so-nb-wallet",
  axCanteen: "pos-ax-wallet",
  axStore: "so-ax-wallet",
  hmCanteen: "pos-hm-wallet",
  hmStore: "so-hm-wallet",
} as const;
