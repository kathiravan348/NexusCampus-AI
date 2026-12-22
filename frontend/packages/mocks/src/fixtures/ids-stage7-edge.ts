/** Stable M79 fixture IDs (D16). */
export const EDGE_NODE = {
  rvNorth: "edn-rv-north",
  rvSouth: "edn-rv-south",
  northbridge: "edn-nb",
  littleSteps: "edn-ls",
  harmony: "edn-hm",
} as const;

export const EDGE_ENROLMENT = {
  rvNorth: "ede-rv-north",
  rvSouth: "ede-rv-south",
  northbridge: "ede-nb",
  harmony: "ede-hm",
  lsRejected: "ede-ls-rejected",
  lsExpired: "ede-ls-expired",
  lsPending: "ede-ls-pending",
} as const;

export const EDGE_CONFLICT = {
  rvGate: "edc-rv-gate",
  rvWallet: "edc-rv-wallet",
  rvMuster: "edc-rv-muster",
  nbPass: "edc-nb-pass",
  nbCard: "edc-nb-card",
} as const;
