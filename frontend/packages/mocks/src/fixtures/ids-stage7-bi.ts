/** Stable M74 fixture IDs (D16). */

export const BI_REPORT = {
  lsAttendance: "bir-ls-attendance",
  lsFees: "bir-ls-fees",
  rvAttendance: "bir-rv-attendance",
  rvFees: "bir-rv-fees",
  nbAttendance: "bir-nb-attendance",
  nbFees: "bir-nb-fees",
  axAttendance: "bir-ax-attendance",
  axFees: "bir-ax-fees",
  hmAttendance: "bir-hm-attendance",
  hmFees: "bir-hm-fees",
} as const;

export const BI_RUN = {
  lsScreen: "brn-ls-screen",
  rvScreen: "brn-rv-screen",
  nbScreen: "brn-nb-screen",
  axScreen: "brn-ax-screen",
  hmScreen: "brn-hm-screen",
  rvCsv: "brn-rv-csv",
  rvXlsx: "brn-rv-xlsx",
  rvPdf: "brn-rv-pdf",
  rvRunning: "brn-rv-running",
} as const;

export const BI_SCHEDULE = {
  rvWeekly: "bsc-rv-weekly",
  nbMonthly: "bsc-nb-monthly",
  lsInactive: "bsc-ls-inactive",
} as const;

export const BI_DASHBOARD = {
  ls: "bdb-ls-overview",
  rv: "bdb-rv-overview",
  nb: "bdb-nb-overview",
  ax: "bdb-ax-overview",
  hm: "bdb-hm-overview",
} as const;

export const BI_TILE = {
  lsAttendance: "btl-ls-attendance",
  lsFees: "btl-ls-fees",
  rvAttendance: "btl-rv-attendance",
  rvFees: "btl-rv-fees",
  nbAttendance: "btl-nb-attendance",
  nbFees: "btl-nb-fees",
  axAttendance: "btl-ax-attendance",
  axFees: "btl-ax-fees",
  hmAttendance: "btl-hm-attendance",
  hmFees: "btl-hm-fees",
} as const;

export const BI_NL_DRAFT = {
  pending: "bnl-rv-pending",
  accepted: "bnl-rv-accepted",
  rejected: "bnl-rv-rejected",
} as const;
