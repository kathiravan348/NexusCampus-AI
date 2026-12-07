/** Stable M87 (scholarships & financial aid) fixture IDs (D16). */

export const AID_SPONSOR = {
  lsNgo: "aid-spn-ls-ngo",
  rvGov: "aid-spn-rv-gov",
  nbDonor: "aid-spn-nb-donor",
  axCsr: "aid-spn-ax-csr",
  hmInst: "aid-spn-hm-inst",
} as const;

export const AID_PROGRAMME = {
  lsNeed: "aid-prg-ls-need",
  rvSports: "aid-prg-rv-sports",
  rvNeed: "aid-prg-rv-need",
  nbMerit: "aid-prg-nb-merit",
  nbNeed: "aid-prg-nb-need",
  axCategory: "aid-prg-ax-category",
  hmOther: "aid-prg-hm-other",
} as const;

export const AID_APPLICATION = {
  lsApproved: "aid-app-ls-approved",
  lsDraft: "aid-app-ls-draft",
  rvApprovedSuspended: "aid-app-rv-approved-suspended",
  rvApprovedOffered: "aid-app-rv-approved-offered",
  rvSubmitted: "aid-app-rv-submitted",
  nbApprovedAccepted: "aid-app-nb-approved-accepted",
  nbApprovedDeclined: "aid-app-nb-approved-declined",
  nbUnderReview: "aid-app-nb-under-review",
  axApprovedEnded: "aid-app-ax-approved-ended",
  axRejected: "aid-app-ax-rejected",
  hmApprovedActive: "aid-app-hm-approved-active",
  hmWithdrawn: "aid-app-hm-withdrawn",
} as const;

export const AID_MEANS_TEST = {
  lsKavya: "aid-mt-ls-kavya",
  rvMia: "aid-mt-rv-mia",
  nbSofia: "aid-mt-nb-sofia",
  axVijay: "aid-mt-ax-vijay",
  hmEthan: "aid-mt-hm-ethan",
} as const;

export const AID_AWARD = {
  lsActive: "aid-awd-ls-active",
  rvSuspended: "aid-awd-rv-suspended",
  rvOffered: "aid-awd-rv-offered",
  nbAccepted: "aid-awd-nb-accepted",
  nbDeclined: "aid-awd-nb-declined",
  axEnded: "aid-awd-ax-ended",
  hmActive: "aid-awd-hm-active",
} as const;

export const AID_RENEWAL_CHECK = {
  lsMet: "aid-ren-ls-met",
  rvNotMet: "aid-ren-rv-not-met",
  nbPending: "aid-ren-nb-pending",
  axWaived: "aid-ren-ax-waived",
  hmMet: "aid-ren-hm-met",
} as const;

export const AID_DISBURSEMENT = {
  lsFeeCredit: "aid-dsb-ls-fee-credit",
  rvFeeCreditReversed: "aid-dsb-rv-fee-credit-reversed",
  nbFeeCreditScheduled: "aid-dsb-nb-fee-credit-scheduled",
  axBankTransfer: "aid-dsb-ax-bank-transfer",
  hmCheque: "aid-dsb-hm-cheque",
} as const;

export const AID_SPONSOR_REPORT = {
  lsShared: "aid-rep-ls-shared",
  rvDraft: "aid-rep-rv-draft",
  nbDraft: "aid-rep-nb-draft",
  axShared: "aid-rep-ax-shared",
  hmShared: "aid-rep-hm-shared",
} as const;

export const AID_ELIGIBILITY_MATCH = {
  lsAccepted: "aid-mat-ls-accepted",
  rvPending: "aid-mat-rv-pending",
  nbPending: "aid-mat-nb-pending",
  axRejected: "aid-mat-ax-rejected",
  hmAccepted: "aid-mat-hm-accepted",
} as const;

/** Opaque D126 file IDs for aid application docs, evidence, letters and sponsor reports. */
export const AID_FILE = {
  appLsApproved: "fil-aid-app-ls-approved",
  appRvSuspended: "fil-aid-app-rv-suspended",
  appRvOffered: "fil-aid-app-rv-offered",
  appRvSubmitted: "fil-aid-app-rv-submitted",
  appNbAccepted: "fil-aid-app-nb-accepted",
  appNbDeclined: "fil-aid-app-nb-declined",
  appNbUnderReview: "fil-aid-app-nb-under-review",
  appAxEnded: "fil-aid-app-ax-ended",
  appAxRejected: "fil-aid-app-ax-rejected",
  appHmActive: "fil-aid-app-hm-active",
  mtLsKavya: "fil-aid-mt-ls-kavya",
  mtRvMia: "fil-aid-mt-rv-mia",
  mtNbSofia: "fil-aid-mt-nb-sofia",
  mtAxVijay: "fil-aid-mt-ax-vijay",
  mtHmEthan: "fil-aid-mt-hm-ethan",
  awdLsActive: "fil-aid-awd-ls-active",
  awdRvSuspended: "fil-aid-awd-rv-suspended",
  awdNbAccepted: "fil-aid-awd-nb-accepted",
  awdAxEnded: "fil-aid-awd-ax-ended",
  awdHmActive: "fil-aid-awd-hm-active",
  repLsShared: "fil-aid-rep-ls-shared",
  repAxShared: "fil-aid-rep-ax-shared",
  repHmShared: "fil-aid-rep-hm-shared",
} as const;
