/** Stable M69 fixture IDs (D16, NEX-550). */
export const INTL_PROFILE = {
  nb: { sofia: "inpr-nb-sofia", aiden: "inpr-nb-aiden" },
  rv: { mia: "inpr-rv-mia" },
} as const;

export const VISA = {
  nb: { sofia: "vsar-nb-sofia", aiden: "vsar-nb-aiden", aidenOld: "vsar-nb-aiden-old" },
  rv: { mia: "vsar-rv-mia" },
} as const;

export const EXCHANGE_AGREEMENT = {
  nb: { lakeshore: "exag-nb-lakeshore", ferncrest: "exag-nb-ferncrest" },
  rv: { montclair: "exag-rv-montclair" },
} as const;

export const EXCHANGE_ENROLMENT = {
  nb: { sofia: "exen-nb-sofia", aiden: "exen-nb-aiden" },
  rv: { mia: "exen-rv-mia" },
} as const;

export const CREDIT_TRANSFER = {
  nb: {
    requested: "crtr-nb-requested",
    approved: "crtr-nb-approved",
    rejected: "crtr-nb-rejected",
  },
} as const;

export const MOBILITY_CHECKLIST = {
  nb: { sofia: "mbcl-nb-sofia", aiden: "mbcl-nb-aiden" },
  rv: { mia: "mbcl-rv-mia" },
} as const;
