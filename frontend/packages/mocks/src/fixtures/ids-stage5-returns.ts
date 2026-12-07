/** Stable M88 (statutory returns & digital archive) fixture IDs (D16). */

export const STATUTORY_RETURN_PACK = {
  inEy: "srp-in-ey",
  gbK12: "srp-gb-k12",
  usHe: "srp-us-he",
  inTp: "srp-in-tp",
  sgSk: "srp-sg-sk",
} as const;

export const STATUTORY_RETURN_RUN = {
  lsTerm1Accepted: "srr-ls-t1-accepted",
  lsTerm2Draft: "srr-ls-t2-draft",
  rvAutumnNeedsFixes: "srr-rv-aut-fixes",
  rvAutumnReady: "srr-rv-aut-ready",
  nbFallSubmitted: "srr-nb-fall-submitted",
  axBatch1Validating: "srr-ax-b1-validating",
  hmAnnualRejected: "srr-hm-annual-rejected",
} as const;

/** Opaque D126 file IDs for statutory return outputs (no storage keys or URLs). */
export const STATUTORY_RETURN_FILE = {
  lsTerm1: "fil-srr-ls-t1",
  rvAutumnReady: "fil-srr-rv-aut-ready",
  nbFall: "fil-srr-nb-fall",
  hmAnnual: "fil-srr-hm-annual",
} as const;

export const STATUTORY_RETURN_ISSUE = {
  lsLearnerResolved: "sri-ls-learner",
  rvLearnerMissing: "sri-rv-learner",
  rvStaffInvalid: "sri-rv-staff",
  rvCourseWarning: "sri-rv-course",
  rvReadyWarning: "sri-rv-ready-warning",
  nbInstitutionResolved: "sri-nb-institution",
  axOtherWarning: "sri-ax-other",
  hmStaffInconsistent: "sri-hm-staff",
} as const;

export const ARCHIVE_RECORD = {
  lsStatutoryReturn: "arc-ls-return",
  lsRegister: "arc-ls-register",
  rvTranscript: "arc-rv-transcript",
  rvMinutes: "arc-rv-minutes",
  nbCertificate: "arc-nb-certificate",
  axStaffRecord: "arc-ax-staff",
  hmOtherShredded: "arc-hm-other",
} as const;

export const ARCHIVE_RECORD_VERSION = {
  lsReturnV1: "arv-ls-return-1",
  lsRegisterV1: "arv-ls-register-1",
  lsRegisterV2: "arv-ls-register-2",
  rvTranscriptV1: "arv-rv-transcript-1",
  rvTranscriptV2: "arv-rv-transcript-2",
  rvTranscriptV3: "arv-rv-transcript-3",
  rvMinutesV1: "arv-rv-minutes-1",
  nbCertificateV1: "arv-nb-certificate-1",
  nbCertificateV2: "arv-nb-certificate-2",
  axStaffV1: "arv-ax-staff-1",
  hmOtherV1: "arv-hm-other-1",
} as const;

/** Opaque D126 file IDs for append-only archive versions (no storage keys or URLs). */
export const ARCHIVE_FILE = {
  lsReturnV1: "fil-arc-ls-return-1",
  lsRegisterV1: "fil-arc-ls-register-1",
  lsRegisterV2: "fil-arc-ls-register-2",
  rvTranscriptV1: "fil-arc-rv-transcript-1",
  rvTranscriptV2: "fil-arc-rv-transcript-2",
  rvTranscriptV3: "fil-arc-rv-transcript-3",
  rvMinutesV1: "fil-arc-rv-minutes-1",
  nbCertificateV1: "fil-arc-nb-certificate-1",
  nbCertificateV2: "fil-arc-nb-certificate-2",
  axStaffV1: "fil-arc-ax-staff-1",
  hmOtherV1: "fil-arc-hm-other-1",
} as const satisfies Record<keyof typeof ARCHIVE_RECORD_VERSION, string>;
