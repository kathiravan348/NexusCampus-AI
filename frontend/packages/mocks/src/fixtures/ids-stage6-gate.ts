/** Stable M60 (visitors & gate) fixture IDs (D16, NEX-512). */

export const GATE = {
  littleSteps: "gate-ls-main",
  riversideNorth: "gate-rv-north",
  northbridge: "gate-nb-main",
  apex: "gate-ax-main",
  harmony: "gate-hm-main",
} as const;

export const VISITOR_PASS = {
  lsGuardianVisit: "vp-ls-guardian-visit",
  lsPreRegistered: "vp-ls-pre-registered",
  rvContractor: "vp-rv-contractor",
  rvDenied: "vp-rv-denied",
  rvPreRegistered: "vp-rv-pre-registered",
  nbInterviewee: "vp-nb-interviewee",
  nbOfficialInside: "vp-nb-official-inside",
  nbPreRegistered: "vp-nb-pre-registered",
  axDelivery: "vp-ax-delivery",
  axPreRegistered: "vp-ax-pre-registered",
  hmGuest: "vp-hm-guest",
  hmCancelled: "vp-hm-cancelled",
  hmPreRegistered: "vp-hm-pre-registered",
} as const;

export const GATE_LOG = {
  lsGuardianIn: "gl-ls-guardian-in",
  lsGuardianOut: "gl-ls-guardian-out",
  lsLearnerOut: "gl-ls-learner-out",
  rvContractorIn: "gl-rv-contractor-in",
  rvContractorOut: "gl-rv-contractor-out",
  rvLearnerOut: "gl-rv-learner-out",
  rvVehicleIn: "gl-rv-vehicle-in",
  nbIntervieweeIn: "gl-nb-interviewee-in",
  nbIntervieweeOutWrong: "gl-nb-interviewee-out-wrong",
  nbIntervieweeOutFixed: "gl-nb-interviewee-out-fixed",
  nbOfficialIn: "gl-nb-official-in",
  axDeliveryIn: "gl-ax-delivery-in",
  axDeliveryOut: "gl-ax-delivery-out",
  hmGuestIn: "gl-hm-guest-in",
  hmGuestOut: "gl-hm-guest-out",
} as const;

export const GATE_RESTRICTION = {
  lsPickupBlocked: "gr-ls-pickup-blocked",
  rvCustodyLimit: "gr-rv-custody-limit",
  nbDenyEntry: "gr-nb-deny-entry",
  nbDenyEntryEnded: "gr-nb-deny-entry-ended",
} as const;
