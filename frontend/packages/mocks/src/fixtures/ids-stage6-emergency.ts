/** Stable M85 (emergency, safety & crisis) fixture IDs (D16, NEX-513). */

export const EMERGENCY_EVENT = {
  lsFireDrill: "em-ls-fire-drill",
  rvLockdownDrill: "em-rv-lockdown-drill",
  rvStorm: "em-rv-storm",
  nbEvacuationDrill: "em-nb-evacuation-drill",
  nbShelterDrillActive: "em-nb-shelter-drill-active",
  axShelterDrill: "em-ax-shelter-drill",
  hmFireDrill: "em-hm-fire-drill",
  hmCancelledDrill: "em-hm-cancelled-drill",
} as const;

export const EMERGENCY_BROADCAST = {
  lsFireDrill: "eb-ls-fire-drill",
  rvLockdownDrill: "eb-rv-lockdown-drill",
  rvStorm: "eb-rv-storm",
  nbEvacuationDrill: "eb-nb-evacuation-drill",
  axShelterDrill: "eb-ax-shelter-drill",
  hmFireDrill: "eb-hm-fire-drill",
} as const;

export const MUSTER_ENTRY = {
  lsKavyaSafe: "mu-ls-kavya-safe",
  lsStaffSafe: "mu-ls-staff-safe",
  rvOliverInjured: "mu-rv-oliver-injured",
  rvMiaMissing: "mu-rv-mia-missing",
  rvMiaSafe: "mu-rv-mia-safe",
  rvStaffSafe: "mu-rv-staff-safe",
  rvDrillLeoSafe: "mu-rv-drill-leo-safe",
  rvDrillStaffSafe: "mu-rv-drill-staff-safe",
  nbJordanSafe: "mu-nb-jordan-safe",
  nbStaffSafe: "mu-nb-staff-safe",
  nbActiveVisitorSafe: "mu-nb-active-visitor-safe",
  nbActiveSofiaOffSite: "mu-nb-active-sofia-off-site",
  axVijaySafe: "mu-ax-vijay-safe",
  axStaffSafe: "mu-ax-staff-safe",
  hmEthanSafe: "mu-hm-ethan-safe",
  hmStaffSafe: "mu-hm-staff-safe",
} as const;

export const REUNIFICATION = {
  lsRohanGuardian: "ru-ls-rohan-guardian",
  lsIshaanStaff: "ru-ls-ishaan-staff",
  rvOliverGuardian: "ru-rv-oliver-guardian",
  rvMiaAuthorised: "ru-rv-mia-authorised",
} as const;

export const CRISIS_LOG = {
  rvStormDecision: "cl-rv-storm-decision",
  rvStormUpdate: "cl-rv-storm-update",
  rvStormAction: "cl-rv-storm-action",
  rvStormStandDown: "cl-rv-storm-stand-down",
} as const;

export const EMERGENCY_AI_DRAFT = {
  lsChecklist: "ead-ls-checklist",
  rvStormAccepted: "ead-rv-storm-accepted",
  rvStormRejected: "ead-rv-storm-rejected",
  nbActiveEdited: "ead-nb-active-edited",
  axPending: "ead-ax-pending",
} as const;
