/** Stable M73 fixture IDs (D16). */
export const GROUP_CATALOGUE_ITEM = {
  feeHeads: "gci-rv-fee-heads",
  gradingSchemes: "gci-rv-grading-schemes",
  curriculum: "gci-rv-curriculum",
  content: "gci-rv-content",
  policies: "gci-rv-policies",
  messageTemplates: "gci-rv-message-templates",
  storeItems: "gci-rv-store-items",
} as const;

export const CATALOGUE_ADOPTION = {
  fees: "gca-rv-fees",
  grading: "gca-rv-grading",
} as const;

export const GROUP_SETTING = {
  attendance: "gst-rv-attendance",
  fees: "gst-rv-fees",
  locale: "gst-rv-locale",
} as const;

export const SETTING_OVERRIDE = {
  fees: "gso-rv-fees",
} as const;

export const FRANCHISE_AGREEMENT = {
  percent: "fra-rv-percent",
  monthly: "fra-rv-monthly",
} as const;

export const ROYALTY_STATEMENT = {
  paid: "rys-rv-paid",
  issued: "rys-rv-issued",
  correction: "rys-rv-correction",
  draft: "rys-rv-draft",
} as const;
