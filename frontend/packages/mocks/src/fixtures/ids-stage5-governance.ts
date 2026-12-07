/** Stable M90 (governance and policy) fixture ids as named constants (D16). */

export const GOVERNANCE_BODY = {
  lsBoard: "gov-body-ls-board",
  rvBoard: "gov-body-rv-board",
  rvSafeguardingSub: "gov-body-rv-safeguarding-sub",
  nbSenate: "gov-body-nb-senate",
  axCommittee: "gov-body-ax-committee",
  hmBoard: "gov-body-hm-board",
} as const;

export const GOVERNANCE_MEETING = {
  lsTerm2Held: "gov-mtg-ls-term2",
  rvAutumnHeld: "gov-mtg-rv-autumn",
  rvSubScheduled: "gov-mtg-rv-sub-spring",
  nbFallHeld: "gov-mtg-nb-fall",
  nbWinterCancelled: "gov-mtg-nb-winter",
  axBlock1Held: "gov-mtg-ax-block1",
  hmMidYearHeld: "gov-mtg-hm-midyear",
} as const;

export const GOVERNANCE_RESOLUTION = {
  lsSafeguarding: "gov-res-ls-safeguarding",
  rvPolicy: "gov-res-rv-policy",
  rvReserve: "gov-res-rv-reserve",
  nbIntegrity: "gov-res-nb-integrity",
  nbTransfer: "gov-res-nb-transfer",
  axItData: "gov-res-ax-it-data",
  hmSafety: "gov-res-hm-safety",
} as const;

export const GOVERNANCE_MINUTES_ID = {
  lsTerm2V1: "gov-min-ls-term2-v1",
  rvAutumnV1: "gov-min-rv-autumn-v1",
  rvAutumnV2: "gov-min-rv-autumn-v2",
  nbFallV1: "gov-min-nb-fall-v1",
  axBlock1V1: "gov-min-ax-block1-v1",
  hmMidYearV1: "gov-min-hm-midyear-v1",
} as const;

export const GOVERNANCE_MINUTES_AI_SUMMARY = {
  lsTerm2: "gov-sum-ls-term2",
  rvAutumn: "gov-sum-rv-autumn",
  nbFall: "gov-sum-nb-fall",
  axBlock1: "gov-sum-ax-block1",
  hmMidYear: "gov-sum-hm-midyear",
} as const;

/** Opaque D126 file ids for governance packs, agenda papers and minutes. */
export const GOVERNANCE_FILE = {
  lsPack1: "fil-gov-ls-pack-1",
  lsPaper1: "fil-gov-ls-paper-1",
  lsMin1: "fil-gov-ls-min-1",
  rvPack1: "fil-gov-rv-pack-1",
  rvPaper1: "fil-gov-rv-paper-1",
  rvPaper2: "fil-gov-rv-paper-2",
  rvPaper3: "fil-gov-rv-paper-3",
  rvMin1: "fil-gov-rv-min-1",
  rvMin2: "fil-gov-rv-min-2",
  nbPack1: "fil-gov-nb-pack-1",
  nbPaper1: "fil-gov-nb-paper-1",
  nbPaper2: "fil-gov-nb-paper-2",
  nbMin1: "fil-gov-nb-min-1",
  axPack1: "fil-gov-ax-pack-1",
  axPaper1: "fil-gov-ax-paper-1",
  axMin1: "fil-gov-ax-min-1",
  hmPack1: "fil-gov-hm-pack-1",
  hmPaper1: "fil-gov-hm-paper-1",
  hmMin1: "fil-gov-hm-min-1",
} as const;

export const POLICY = {
  lsSafeguarding: "pol-ls-safeguarding",
  rvSafeguarding: "pol-rv-safeguarding",
  rvFinance: "pol-rv-finance",
  nbAcademic: "pol-nb-academic",
  nbHr: "pol-nb-hr",
  axItData: "pol-ax-it-data",
  hmHealthSafety: "pol-hm-health-safety",
  hmOther: "pol-hm-other",
} as const;

export const POLICY_VERSION = {
  lsSafeV1: "plv-ls-safe-v1",
  lsSafeV2: "plv-ls-safe-v2",
  rvSafeV1: "plv-rv-safe-v1",
  rvSafeV2: "plv-rv-safe-v2",
  rvFinV1: "plv-rv-fin-v1",
  nbAcadV1: "plv-nb-acad-v1",
  nbAcadV2: "plv-nb-acad-v2",
  nbHrV1: "plv-nb-hr-v1",
  axItV1: "plv-ax-it-v1",
  hmHsV1: "plv-hm-hs-v1",
  hmHsV2: "plv-hm-hs-v2",
  hmOtherV1: "plv-hm-other-v1",
} as const;

/** Opaque D126 file ids for policy documents. */
export const POLICY_FILE = {
  lsSafeV1: "fil-pol-ls-safe-v1",
  lsSafeV2: "fil-pol-ls-safe-v2",
  rvSafeV1: "fil-pol-rv-safe-v1",
  rvSafeV2: "fil-pol-rv-safe-v2",
  rvFinV1: "fil-pol-rv-fin-v1",
  nbAcadV1: "fil-pol-nb-acad-v1",
  nbAcadV2: "fil-pol-nb-acad-v2",
  nbHrV1: "fil-pol-nb-hr-v1",
  axItV1: "fil-pol-ax-it-v1",
  hmHsV1: "fil-pol-hm-hs-v1",
  hmHsV2: "fil-pol-hm-hs-v2",
  hmOtherV1: "fil-pol-hm-other-v1",
} as const satisfies Record<keyof typeof POLICY_VERSION, string>;

export const POLICY_ACKNOWLEDGEMENT = {
  lsStaffArjun: "pak-ls-staff-arjun",
  lsGuardianSunita: "pak-ls-guardian-sunita",
  rvStaffTom: "pak-rv-staff-tom",
  rvGuardianGrace: "pak-rv-guardian-grace",
  nbStaffElena: "pak-nb-staff-elena",
  nbLearnerJordan: "pak-nb-learner-jordan",
  axStaffMeena: "pak-ax-staff-meena",
  axLearnerArun: "pak-ax-learner-arun",
  hmStaffDaniel: "pak-hm-staff-daniel",
  hmLearnerRachel: "pak-hm-learner-rachel",
  hmGuardianMei: "pak-hm-guardian-mei",
} as const;

export const POLICY_ACKNOWLEDGEMENT_CLIENT = {
  lsStaffArjun: "90000000-0000-4000-8000-000000000001",
  lsGuardianSunita: "90000000-0000-4000-8000-000000000002",
  rvStaffTom: "90000000-0000-4000-8000-000000000003",
  rvGuardianGrace: "90000000-0000-4000-8000-000000000004",
  nbStaffElena: "90000000-0000-4000-8000-000000000005",
  nbLearnerJordan: "90000000-0000-4000-8000-000000000006",
  axStaffMeena: "90000000-0000-4000-8000-000000000007",
  axLearnerArun: "90000000-0000-4000-8000-000000000008",
  hmStaffDaniel: "90000000-0000-4000-8000-000000000009",
  hmLearnerRachel: "90000000-0000-4000-8000-00000000000a",
  hmGuardianMei: "90000000-0000-4000-8000-00000000000b",
} as const satisfies Record<keyof typeof POLICY_ACKNOWLEDGEMENT, string>;
