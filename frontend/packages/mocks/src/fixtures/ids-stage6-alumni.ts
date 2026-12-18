/** Stable M70 fixture IDs (D16, NEX-551). */
export const ALUMNUS = {
  nb: { jordan: "alumn-nb-jordan", maren: "alumn-nb-maren", ellis: "alumn-nb-ellis" },
  rv: { rowan: "alumn-rv-rowan", tess: "alumn-rv-tess" },
} as const;

export const ALUMNI_EVENT = {
  nb: { reunion: "alev-nb-reunion", webinar: "alev-nb-webinar" },
  rv: { meet: "alev-rv-meet" },
} as const;

export const ENDOWMENT_FUND = {
  nb: { library: "endf-nb-library", general: "endf-nb-general" },
  rv: { learning: "endf-rv-learning" },
} as const;

export const CAMPAIGN = {
  nb: { library: "alcp-nb-library", general: "alcp-nb-general" },
  rv: { learning: "alcp-rv-learning" },
} as const;

export const DONATION = {
  nb: { online: "aldn-nb-online", transfer: "aldn-nb-transfer", cheque: "aldn-nb-cheque" },
  rv: { cash: "aldn-rv-cash", online: "aldn-rv-online" },
} as const;

export const DONOR_SEGMENT = {
  nb: { graduates: "alseg-nb-graduates", returning: "alseg-nb-returning" },
} as const;

export const APPEAL_DRAFT = {
  nb: { library: "alap-nb-library", general: "alap-nb-general" },
  rv: { learning: "alap-rv-learning" },
} as const;
