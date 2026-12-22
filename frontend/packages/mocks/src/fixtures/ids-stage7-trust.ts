/** Stable M82 fixture IDs (D16). */
export const TRUST_INCIDENT = {
  api: "tin-api",
  sync: "tin-sync",
  maintenance: "tin-maintenance",
} as const;

export const TRUST_CERT = {
  iso27001: "tcr-iso27001",
  dpdp: "tcr-dpdp",
  soc2: "tcr-soc2",
  iso27701: "tcr-iso27701",
  gdpr: "tcr-gdpr",
} as const;

export const TRUST_SUBPROCESSOR = {
  hosting: "tsp-hosting",
  email: "tsp-email",
  payments: "tsp-payments",
  errors: "tsp-errors",
} as const;
