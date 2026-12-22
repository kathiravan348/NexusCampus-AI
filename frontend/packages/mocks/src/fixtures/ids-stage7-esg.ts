import type { EsgActivity } from "../../../contracts/src/esg";

/** Stable M81 fixture IDs (D16). */
export const ESG_FX_RECORD = {
  rvElectricity: "esr-rv-electricity",
  rvMains: "esr-rv-mains",
  rvDiesel: "esr-rv-diesel",
  rvLandfill: "esr-rv-landfill",
  rvRecycled: "esr-rv-recycled",
  rvComposted: "esr-rv-composted",
  rvBus: "esr-rv-bus",
  rvCar: "esr-rv-car",
  rvWalkCycle: "esr-rv-walk-cycle",
  nbElectricity: "esr-nb-electricity",
  nbGas: "esr-nb-gas",
  nbRail: "esr-nb-rail",
  nbAir: "esr-nb-air",
  nbHazardous: "esr-nb-hazardous",
} as const;

/** The platform factor of one activity. */
export const esgFxFactorId = (activity: EsgActivity) => `esf-${activity.replaceAll("_", "-")}`;
export const ESG_FX_FACTOR = {
  rvElectricity: "esf-rv-electricity",
  expiredElectricity: "esf-electricity-2025",
} as const;

export const ESG_FX_REPORT = {
  rvOctober: "esc-rv-2026-10",
  rvSeptember: "esc-rv-2026-09",
  nbOctober: "esc-nb-2026-10",
  nbSeptember: "esc-nb-2026-09",
} as const;

export const ESG_FX_DRAFT = {
  rvOctober: "esd-rv-2026-10",
  rvSeptember: "esd-rv-2026-09",
  nbOctober: "esd-nb-2026-10",
} as const;
