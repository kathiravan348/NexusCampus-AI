import type { EmployerReview, LogbookSummary } from "@nexus/contracts";
import { TENANT } from "./ids";
import { EMPLOYER_REVIEW, INTERNSHIP, LOGBOOK_SUMMARY } from "./ids-stage6-internships";
import { GATE_STAFF } from "./visitors-gate";

const tenantId = TENANT.northbridge;

export const EMPLOYER_REVIEWS: readonly EmployerReview[] = [
  {
    id: EMPLOYER_REVIEW.nb.sofiaMid,
    tenantId,
    internshipId: INTERNSHIP.nb.sofia,
    stage: "mid",
    ratings: [
      { criterion: "Punctuality", score: 4 },
      { criterion: "Technical skill", score: 3 },
    ],
    comments: "Continue documenting the data preparation steps.",
    recommendHire: null,
    submittedVia: "portal_link",
    submittedAt: "2026-12-17T10:00:00Z",
  },
  {
    id: EMPLOYER_REVIEW.nb.aidenMid,
    tenantId,
    internshipId: INTERNSHIP.nb.aiden,
    stage: "mid",
    ratings: [
      { criterion: "Punctuality", score: 4 },
      { criterion: "Teamwork", score: 4 },
      { criterion: "Technical skill", score: 3 },
    ],
    comments: null,
    recommendHire: null,
    submittedVia: "mentor_entry",
    submittedAt: "2026-10-15T10:00:00Z",
  },
  {
    id: EMPLOYER_REVIEW.nb.aidenFinal,
    tenantId,
    internshipId: INTERNSHIP.nb.aiden,
    stage: "final",
    ratings: [
      { criterion: "Punctuality", score: 5 },
      { criterion: "Teamwork", score: 4 },
      { criterion: "Technical skill", score: 4 },
    ],
    comments: "Completed the equipment trials and updated the checklist.",
    recommendHire: true,
    submittedVia: "portal_link",
    submittedAt: "2026-10-26T10:00:00Z",
  },
];

export const LOGBOOK_SUMMARIES: readonly LogbookSummary[] = [
  {
    id: LOGBOOK_SUMMARY.nb.sofiaPending,
    tenantId,
    internshipId: INTERNSHIP.nb.sofia,
    aiGenerated: true,
    fromWeek: "2026-11-30",
    toWeek: "2026-12-07",
    summary: "Organised sample datasets and prepared comparison tables.",
    reasons: ["The entries describe data validation and record grouping."],
    decision: "pending",
    decidedByStaffProfileId: null,
    decidedAt: null,
    createdAt: "2026-12-14T09:00:00Z",
  },
  {
    id: LOGBOOK_SUMMARY.nb.aidenAccepted,
    tenantId,
    internshipId: INTERNSHIP.nb.aiden,
    aiGenerated: true,
    fromWeek: "2026-10-05",
    toWeek: "2026-10-19",
    summary: "Prepared a setup checklist, recorded equipment readings and compiled trial records.",
    reasons: ["The approved entries describe setup, testing and documentation."],
    decision: "accepted",
    decidedByStaffProfileId: GATE_STAFF.nb,
    decidedAt: "2026-10-27T10:00:00Z",
    createdAt: "2026-10-27T09:00:00Z",
  },
  {
    id: LOGBOOK_SUMMARY.nb.aidenRejected,
    tenantId,
    internshipId: INTERNSHIP.nb.aiden,
    aiGenerated: true,
    fromWeek: "2026-10-05",
    toWeek: "2026-10-12",
    summary: "Reviewed equipment setup procedures and recorded trial readings.",
    reasons: ["Both weeks describe equipment preparation and testing."],
    decision: "rejected",
    decidedByStaffProfileId: GATE_STAFF.nb,
    decidedAt: "2026-10-20T10:00:00Z",
    createdAt: "2026-10-20T09:00:00Z",
  },
];
