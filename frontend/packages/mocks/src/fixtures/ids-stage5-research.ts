/** Stable M71 (research) and M72 (accreditation) fixture IDs (D16). */

export const RESEARCH_PROJECT = {
  nbActive: "rpr-nb-ml-systems",
  nbCompleted: "rpr-nb-compilers",
  nbProposed: "rpr-nb-privacy",
  axActive: "rpr-ax-pedagogy",
  axWithdrawn: "rpr-ax-benchmarks",
} as const;

export const RESEARCH_GRANT = {
  nbAwarded: "rgr-nb-ml-awarded",
  nbClosed: "rgr-nb-compilers-closed",
  nbSubmitted: "rgr-nb-privacy-submitted",
  axAwarded: "rgr-ax-pedagogy-awarded",
  axDrafting: "rgr-ax-pedagogy-drafting",
  axDeclined: "rgr-ax-benchmarks-declined",
} as const;

export const RESEARCH_BUDGET_LINE = {
  nbStaff: "rbl-nb-staff",
  nbEquipment: "rbl-nb-equipment",
  nbOverhead: "rbl-nb-overhead",
  nbTravel: "rbl-nb-travel",
  nbOther: "rbl-nb-other",
  axStaff: "rbl-ax-staff",
  axConsumables: "rbl-ax-consumables",
} as const;

export const RESEARCH_PUBLICATION = {
  nbJournal: "rpu-nb-journal",
  nbConference: "rpu-nb-conference",
  nbBook: "rpu-nb-book",
  nbChapter: "rpu-nb-chapter",
  nbThesis: "rpu-nb-thesis",
  nbDataset: "rpu-nb-dataset",
  axReport: "rpu-ax-report",
  axOther: "rpu-ax-other",
} as const;

export const RESEARCH_ETHICS_APPROVAL = {
  nbApproved: "ret-nb-ml-approved",
  nbConditional: "ret-nb-privacy-conditional",
  nbExpired: "ret-nb-compilers-expired",
  nbDraft: "ret-nb-privacy-draft",
  axSubmitted: "ret-ax-pedagogy-submitted",
  axRejected: "ret-ax-benchmarks-rejected",
  axWithdrawn: "ret-ax-benchmarks-withdrawn",
} as const;

/** Opaque D126 file IDs for M71 grant agreements, publications and ethics decisions. */
export const RESEARCH_FILE = {
  nbGrantAwarded: "fil-m71-nb-grant-ml",
  nbGrantClosed: "fil-m71-nb-grant-compilers",
  axGrantAwarded: "fil-m71-ax-grant-pedagogy",
  nbJournalPdf: "fil-m71-nb-pub-journal",
  nbConfPreprint: "fil-m71-nb-pub-conf",
  nbDatasetArchive: "fil-m71-nb-pub-dataset",
  axReportPdf: "fil-m71-ax-pub-report",
  nbEthicsApproved: "fil-m71-nb-ethics-approved",
  nbEthicsConditional: "fil-m71-nb-ethics-cond",
  nbEthicsExpired: "fil-m71-nb-ethics-expired",
  axEthicsRejected: "fil-m71-ax-ethics-rejected",
} as const;

export const ACCREDITATION_FRAMEWORK = {
  globalHeActive: "afw-global-he-2026",
  rvActive: "afw-rv-k12-2026",
  axActive: "afw-ax-tp-2026",
  nbDraft: "afw-nb-cs-2027",
  rvRetired: "afw-rv-k12-2021",
} as const;

export const ACCREDITATION_CRITERION = {
  heCurr: "acr-he-1",
  heCurrMap: "acr-he-1-1",
  heRes: "acr-he-2",
  heResOutputs: "acr-he-2-1",
  heStaff: "acr-he-3",
  rvTeach: "acr-rv-1",
  rvTeachPlan: "acr-rv-1-1",
  rvLead: "acr-rv-2",
  axCurr: "acr-ax-1",
  axRes: "acr-ax-2",
  nbDraftLabs: "acr-nb-draft-1",
  rvRetiredLegacy: "acr-rv-ret-1",
} as const;

export const ACCREDITATION_EVIDENCE_LINK = {
  nbOutcomeFramework: "ael-nb-outcome",
  nbResearchProject: "ael-nb-project",
  nbPublication: "ael-nb-publication",
  nbAsset: "ael-nb-asset",
  rvOutcomeFramework: "ael-rv-outcome",
  rvLessonPlan: "ael-rv-lesson-plan",
  rvPosition: "ael-rv-position",
  rvFileOnly: "ael-rv-file",
  axProgram: "ael-ax-program",
  axResearchProject: "ael-ax-project",
} as const;

export const ACCREDITATION_SELF_STUDY_REPORT = {
  nbSubmitted: "ass-nb-2026",
  rvApproved: "ass-rv-2026",
  axInReview: "ass-ax-2026",
  nbDrafting: "ass-nb-2027-draft",
} as const;

/** Opaque D126 file IDs for M72 evidence uploads and submitted self-study reports. */
export const ACCREDITATION_FILE = {
  nbResearchDossier: "fil-m72-nb-research-dossier",
  rvGovernancePack: "fil-m72-rv-eval-pack",
  nbSelfStudyOutput: "fil-m72-nb-ssr-2026",
} as const;
