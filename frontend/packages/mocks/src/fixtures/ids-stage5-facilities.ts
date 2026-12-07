/** Stable M59 and M89 fixture IDs as named constants (D16). */

export const FACILITY_BOOKING = {
  lsConfirmed: "fkb-ls-confirmed",
  rvConfirmedMorning: "fkb-rv-confirmed-am",
  rvConfirmedAfternoon: "fkb-rv-confirmed-pm",
  nbRequested: "fkb-nb-requested",
  nbRejected: "fkb-nb-rejected",
  axCancelled: "fkb-ax-cancelled",
  hmConfirmed: "fkb-hm-confirmed",
} as const;

export const MAINTENANCE_TICKET = {
  lsCarpentry: "mtk-ls-carpentry",
  lsCleaning: "mtk-ls-cleaning",
  rvIt: "mtk-rv-it",
  rvPlumbing: "mtk-rv-plumbing",
  nbElectrical: "mtk-nb-electrical",
  nbHvac: "mtk-nb-hvac",
  axCivil: "mtk-ax-civil",
  hmOther: "mtk-hm-other",
} as const;

export const MAINTENANCE_TICKET_CLIENT = {
  lsCarpentry: "30000000-0000-4000-8000-000000000001",
  lsCleaning: "30000000-0000-4000-8000-000000000002",
  rvIt: "30000000-0000-4000-8000-000000000003",
  rvPlumbing: "30000000-0000-4000-8000-000000000004",
  nbElectrical: "30000000-0000-4000-8000-000000000005",
  nbHvac: "30000000-0000-4000-8000-000000000006",
  axCivil: "30000000-0000-4000-8000-000000000007",
  hmOther: "30000000-0000-4000-8000-000000000008",
} as const satisfies Record<keyof typeof MAINTENANCE_TICKET, string>;

export const MAINTENANCE_PLAN = {
  lsPlayroom: "mpl-ls-playroom",
  rvProjector: "mpl-rv-projector",
  rvScienceLab: "mpl-rv-science-lab",
  nbCentrifuge: "mpl-nb-centrifuge",
  axAnnex: "mpl-ax-annex",
  hmRecital: "mpl-hm-recital",
} as const;

export const MAINTENANCE_AI_TRIAGE = {
  lsCarpentry: "mtr-ls-carpentry",
  rvPlumbing: "mtr-rv-plumbing",
  nbElectrical: "mtr-nb-electrical",
  axCivil: "mtr-ax-civil",
  hmOther: "mtr-hm-other",
} as const;

/** Opaque D126 file IDs for maintenance photos, calibration certificates and practical evidence. */
export const FACILITY_FILE = {
  lsShelfPhoto: "fil-mtk-ls-shelf",
  rvProjectorPhoto: "fil-mtk-rv-projector",
  rvSinkPhoto1: "fil-mtk-rv-sink-1",
  rvSinkPhoto2: "fil-mtk-rv-sink-2",
  nbHvacPhoto: "fil-mtk-nb-hvac",
  axRoofPhoto: "fil-mtk-ax-roof",
  rvProjectorCert: "fil-cal-rv-projector",
  nbCentrifugeCert: "fil-cal-nb-centrifuge",
  axSafetyCert: "fil-cal-ax-safety",
  rvLabSheet1: "fil-prc-rv-titration-1",
  nbClinicalCheck: "fil-prc-nb-clinical-1",
  nbFlightLog1: "fil-prc-nb-flight-1",
  nbFlightLog2: "fil-prc-nb-flight-2",
  axOpticsSheet: "fil-prc-ax-optics-1",
} as const;

export const LAB_SAFETY_LOG = {
  rvSpill: "lsl-rv-spill",
  rvInspection: "lsl-rv-inspection",
  nbCleanerUseMl: "lsl-nb-cleaner-ml",
  nbCleanerDisposalL: "lsl-nb-cleaner-l",
  nbClayUseG: "lsl-nb-clay-g",
  nbClayDisposalKg: "lsl-nb-clay-kg",
  nbCleanerEach: "lsl-nb-cleaner-each",
  axIncident: "lsl-ax-incident",
  axInspection: "lsl-ax-inspection",
} as const;

export const LAB_SAFETY_LOG_CLIENT = {
  rvSpill: "40000000-0000-4000-8000-000000000001",
  rvInspection: "40000000-0000-4000-8000-000000000002",
  nbCleanerUseMl: "40000000-0000-4000-8000-000000000003",
  nbCleanerDisposalL: "40000000-0000-4000-8000-000000000004",
  nbClayUseG: "40000000-0000-4000-8000-000000000005",
  nbClayDisposalKg: "40000000-0000-4000-8000-000000000006",
  nbCleanerEach: "40000000-0000-4000-8000-000000000007",
  axIncident: "40000000-0000-4000-8000-000000000008",
  axInspection: "40000000-0000-4000-8000-000000000009",
} as const satisfies Record<keyof typeof LAB_SAFETY_LOG, string>;

export const LAB_RISK_CHECK = {
  rvCleared: "lrk-rv-cleared",
  nbBlocked: "lrk-nb-blocked",
  axCleared: "lrk-ax-cleared",
} as const;

export const EQUIPMENT_CALIBRATION = {
  rvProjector: "eqc-rv-projector",
  nbCentrifuge: "eqc-nb-centrifuge",
  nbVan: "eqc-nb-van",
  axClassroom: "eqc-ax-classroom",
} as const;

export const PRACTICAL_COMPETENCY = {
  rvTitration: "pcm-rv-titration",
  nbClinical: "pcm-nb-clinical",
  nbFlight: "pcm-nb-flight",
  axOptics: "pcm-ax-optics",
} as const;

export const PRACTICAL_LOG = {
  rvOliver1: "plg-rv-oliver-1",
  rvOliver2: "plg-rv-oliver-2",
  nbJordanClinical1: "plg-nb-jordan-1",
  nbJordanClinical2: "plg-nb-jordan-2",
  nbSofiaFlight1: "plg-nb-sofia-1",
  nbSofiaFlight2: "plg-nb-sofia-2",
  nbSofiaFlight3: "plg-nb-sofia-3",
  axArunOptics1: "plg-ax-arun-1",
} as const;

export const PRACTICAL_LOG_CLIENT = {
  rvOliver1: "50000000-0000-4000-8000-000000000001",
  rvOliver2: "50000000-0000-4000-8000-000000000002",
  nbJordanClinical1: "50000000-0000-4000-8000-000000000003",
  nbJordanClinical2: "50000000-0000-4000-8000-000000000004",
  nbSofiaFlight1: "50000000-0000-4000-8000-000000000005",
  nbSofiaFlight2: "50000000-0000-4000-8000-000000000006",
  nbSofiaFlight3: "50000000-0000-4000-8000-000000000007",
  axArunOptics1: "50000000-0000-4000-8000-000000000008",
} as const satisfies Record<keyof typeof PRACTICAL_LOG, string>;
