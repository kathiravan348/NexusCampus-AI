/** Every M63 (service desk & grievances) fixture id as a named constant (D16). */

export const SERVICE_CATALOGUE_ITEM = {
  lsWelfare: "sci-ls-welfare",
  lsFees: "sci-ls-fees",
  rvIt: "sci-rv-it",
  rvFacilities: "sci-rv-facilities",
  nbAcademic: "sci-nb-academic",
  nbHr: "sci-nb-hr",
  axPublic: "sci-ax-public",
  axAcademic: "sci-ax-academic",
  hmFacilities: "sci-hm-facilities",
  hmFinance: "sci-hm-finance",
} as const;

export const SERVICE_REQUEST = {
  lsDietary: "srq-ls-dietary",
  lsReceipt: "srq-ls-receipt",
  rvTablet: "srq-rv-tablet",
  rvGrievance: "srq-rv-grievance",
  nbTranscript: "srq-nb-transcript",
  nbLabNoise: "srq-nb-lab-noise",
  axBatch: "srq-ax-batch",
  axBrochure: "srq-ax-brochure",
  hmPiano: "srq-hm-piano",
  hmScheduleComplaint: "srq-hm-schedule",
} as const;

/** Opaque D126 attachment file ids (no names, storage keys or URLs). */
export const SERVICE_FILE = {
  rvTabletScreen: "fil-m63-rv-01",
  nbChecklist: "fil-m63-nb-01",
  hmStudioNote: "fil-m63-hm-01",
} as const;

export const SERVICE_REQUEST_EVENT = {
  lsDietaryComment: "sre-ls-dietary-comment",
  lsDietaryResolved: "sre-ls-dietary-resolved",
  lsReceiptResolved: "sre-ls-receipt-resolved",
  lsReceiptClosed: "sre-ls-receipt-closed",
  rvTabletAssign: "sre-rv-tablet-assign",
  rvTabletStart: "sre-rv-tablet-start",
  rvTabletEscalate: "sre-rv-tablet-escalate",
  rvGrievanceRoute: "sre-rv-grievance-route",
  rvGrievanceStart: "sre-rv-grievance-start",
  nbTranscriptStart: "sre-nb-transcript-start",
  nbTranscriptWait: "sre-nb-transcript-wait",
  axBrochureWithdrawn: "sre-ax-brochure-withdrawn",
  hmPianoResolved: "sre-hm-piano-resolved",
  hmScheduleComment: "sre-hm-schedule-comment",
  hmScheduleResolved: "sre-hm-schedule-resolved",
} as const;

export const SERVICE_DESK_AI_SUGGESTION = {
  lsDietaryDraft: "sai-ls-dietary-draft",
  rvTabletTriage: "sai-rv-tablet-triage",
  nbTranscriptDraft: "sai-nb-transcript-draft",
  nbLabNoiseTriage: "sai-nb-lab-noise-triage",
  axBatchTriage: "sai-ax-batch-triage",
  hmPianoDraft: "sai-hm-piano-draft",
} as const;
