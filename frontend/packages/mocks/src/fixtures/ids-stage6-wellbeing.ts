/** Stable M62 (wellbeing, behaviour & safeguarding) fixture IDs (D16, NEX-539). */

export const BEHAVIOUR_POINT = {
  lsAnayaHelpful: "bp-ls-anaya-helpful",
  lsRohanSnatching: "bp-ls-rohan-snatching",
  rvEllaTeamwork: "bp-rv-ella-teamwork",
  rvLeoLate: "bp-rv-leo-late",
  rvLeoLateCorrected: "bp-rv-leo-late-corrected",
  nbAidenKindness: "bp-nb-aiden-kindness",
  nbNoraDisruption: "bp-nb-nora-disruption",
  axArunProject: "bp-ax-arun-project",
  axNilaPhone: "bp-ax-nila-phone",
  hmMarcusLeadership: "bp-hm-marcus-leadership",
  hmRachelLate: "bp-hm-rachel-late",
  hmRachelHomework: "bp-hm-rachel-homework",
} as const;

export const BEHAVIOUR_INCIDENT = {
  lsRohanPush: "bi-ls-rohan-push",
  rvEllaLeoArgument: "bi-rv-ella-leo-argument",
  nbNoraOnline: "bi-nb-nora-online",
} as const;

export const COUNSELLING_SESSION = {
  rvMiaInPerson: "cs-rv-mia-in-person",
  axNilaOnline: "cs-ax-nila-online",
  hmRachelPhone: "cs-hm-rachel-phone",
} as const;

export const SAFEGUARDING_CASE = {
  lsIshaanConcern: "sg-ls-ishaan-concern",
  nbNoraOnline: "sg-nb-nora-online",
  hmMarcusEarlyHelp: "sg-hm-marcus-early-help",
} as const;

export const SAFEGUARDING_ENTRY = {
  lsIshaanConcern: "sge-ls-ishaan-concern",
  lsIshaanMeeting: "sge-ls-ishaan-meeting",
  nbNoraConcern: "sge-nb-nora-concern",
  nbNoraAction: "sge-nb-nora-action",
  nbNoraReferral: "sge-nb-nora-referral",
  hmMarcusConcern: "sge-hm-marcus-concern",
  hmMarcusAction: "sge-hm-marcus-action",
  hmMarcusOutcome: "sge-hm-marcus-outcome",
} as const;

/** Harmony only: the one demo tenant that switched risk signals on (D199). */
export const RISK_SIGNAL = {
  hmRachelPending: "rs-hm-rachel-pending",
  hmMarcusActedOn: "rs-hm-marcus-acted-on",
  hmEthanDismissed: "rs-hm-ethan-dismissed",
} as const;
