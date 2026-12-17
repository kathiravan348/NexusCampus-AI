/** Stable M61 (health centre) fixture IDs (D16, NEX-514). */

export const CLINIC_VISIT = {
  lsKavyaRash: "cv-ls-kavya-rash",
  rvOliverStorm: "cv-rv-oliver-storm",
  rvStaffHeadache: "cv-rv-staff-headache",
  nbSofiaOpen: "cv-nb-sofia-open",
  axVijayFever: "cv-ax-vijay-fever",
  hmEthanSprain: "cv-hm-ethan-sprain",
} as const;

export const MEDICATION_ORDER = {
  rvMiaInhaler: "mo-rv-mia-inhaler",
  axDivyaDailyEnded: "mo-ax-divya-daily-ended",
  hmChloeAntihistamine: "mo-hm-chloe-antihistamine",
} as const;

export const MEDICATION_ADMINISTRATION = {
  rvMiaGiven: "ma-rv-mia-given",
  rvMiaRefused: "ma-rv-mia-refused",
  axDivyaGiven: "ma-ax-divya-given",
  axDivyaMissed: "ma-ax-divya-missed",
  axDivyaMissedCorrected: "ma-ax-divya-missed-corrected",
  hmChloeNotAvailable: "ma-hm-chloe-not-available",
} as const;

export const IMMUNISATION = {
  lsKavyaClinic: "im-ls-kavya-clinic",
  lsRohanGuardianRecord: "im-ls-rohan-guardian-record",
  hmEthanOutside: "im-hm-ethan-outside",
} as const;

export const ALLERGY = {
  lsKavyaEgg: "al-ls-kavya-egg",
  rvLeoPeanut: "al-rv-leo-peanut",
  nbJordanLatex: "al-nb-jordan-latex",
  hmChloeSesame: "al-hm-chloe-sesame",
} as const;

export const HEALTH_INCIDENT = {
  rvOliverStorm: "hi-rv-oliver-storm",
  lsIshaanBump: "hi-ls-ishaan-bump",
  hmEthanSprain: "hi-hm-ethan-sprain",
} as const;
