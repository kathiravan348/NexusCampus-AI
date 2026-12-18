/** Stable M67 fixture IDs (D16, NEX-548). */
export const RECRUITER = {
  rv: {
    studio: "plrc-rv-studio",
    works: "plrc-rv-works",
  },
  nb: {
    labs: "plrc-nb-labs",
    systems: "plrc-nb-systems",
  },
} as const;

export const PLACEMENT_DRIVE = {
  rv: {
    careers: "pldr-rv-careers",
    design: "pldr-rv-design",
  },
  nb: {
    graduate: "pldr-nb-graduate",
    research: "pldr-nb-research",
  },
} as const;

export const PLACEMENT_APPLICATION = {
  rv: {
    oliver: "plap-rv-oliver",
    mia: "plap-rv-mia",
  },
  nb: {
    jordan: "plap-nb-jordan",
    sofia: "plap-nb-sofia",
    aiden: "plap-nb-aiden",
    nora: "plap-nb-nora",
    jordanResearch: "plap-nb-jordan-research",
    sofiaResearch: "plap-nb-sofia-research",
    aidenResearch: "plap-nb-aiden-research",
  },
} as const;

export const PLACEMENT_OFFER = {
  nb: {
    jordan: "plof-nb-jordan",
    sofia: "plof-nb-sofia",
    aiden: "plof-nb-aiden",
    nora: "plof-nb-nora",
  },
} as const;

export const GUIDANCE_SESSION = {
  rv: {
    oliver: "plgs-rv-oliver",
  },
  nb: {
    jordan: "plgs-nb-jordan",
    sofia: "plgs-nb-sofia",
  },
} as const;

export const RESUME_REVIEW = {
  rv: {
    mia: "plrr-rv-mia",
  },
  nb: {
    jordan: "plrr-nb-jordan",
  },
} as const;

export const JOB_MATCH = {
  rv: {
    mia: "pljm-rv-mia",
  },
  nb: {
    jordan: "pljm-nb-jordan",
    sofia: "pljm-nb-sofia",
  },
} as const;
