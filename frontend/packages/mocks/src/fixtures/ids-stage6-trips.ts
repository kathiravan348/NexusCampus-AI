/** Stable M66 fixture IDs (D16, NEX-547). */
export const TRIP = {
  ls: {
    garden: "trpm-ls-garden",
    puppet: "trpm-ls-puppet",
  },
  rv: {
    museum: "trpm-rv-museum",
    camp: "trpm-rv-camp",
    gallery: "trpm-rv-gallery",
  },
} as const;

export const TRIP_VERSION = {
  ls: {
    garden: "trpv-ls-garden",
    puppet: "trpv-ls-puppet",
  },
  rv: {
    museum: "trpv-rv-museum",
    camp: "trpv-rv-camp",
    campRevised: "trpv-rv-camp-revised",
    gallery: "trpv-rv-gallery",
  },
} as const;

export const RISK_ASSESSMENT = {
  ls: {
    garden: "trra-ls-garden",
  },
  rv: {
    museum: "trra-rv-museum",
    camp: "trra-rv-camp",
    campRevised: "trra-rv-camp-revised",
    gallery: "trra-rv-gallery",
  },
} as const;

export const TRIP_AI_DRAFT = {
  ls: {
    puppet: "trad-ls-puppet",
  },
  rv: {
    museum: "trad-rv-museum",
    gallery: "trad-rv-gallery",
  },
} as const;

export const TRIP_CONSENT = {
  ls: {
    gardenGiven: "trcn-ls-garden-given",
    gardenWithdrawn: "trcn-ls-garden-withdrawn",
    gardenRefused: "trcn-ls-garden-refused",
  },
  rv: {
    campOriginal: "trcn-rv-camp-original",
    campRevised: "trcn-rv-camp-revised",
    museumOliver: "trcn-rv-museum-oliver",
    museumLeo: "trcn-rv-museum-leo",
  },
} as const;

export const TRIP_PAYMENT = {
  rv: {
    museumOliver: "trpy-rv-museum-oliver",
    museumLeo: "trpy-rv-museum-leo",
  },
} as const;

export const TRIP_ROLL_CALL = {
  rv: {
    entrance: "trrc-rv-entrance",
    exit: "trrc-rv-exit",
  },
} as const;
