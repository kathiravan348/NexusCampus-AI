import type { GuidanceSession, JobMatch, ResumeReview } from "@nexus/contracts";
import { TENANT } from "./ids";
import { LEARNER } from "./ids-stage3";
import {
  GUIDANCE_SESSION,
  JOB_MATCH,
  PLACEMENT_APPLICATION,
  PLACEMENT_DRIVE,
  RESUME_REVIEW,
} from "./ids-stage6-placement";
import { GATE_STAFF } from "./visitors-gate";

const { riverside: RV, northbridge: NB } = TENANT;
const createdAt = "2026-11-14T09:00:00Z";

export const GUIDANCE_SESSIONS: readonly GuidanceSession[] = [
  {
    id: GUIDANCE_SESSION.rv.oliver,
    tenantId: RV,
    learnerId: LEARNER.rvOliver,
    counsellorStaffProfileId: GATE_STAFF.rvLead,
    at: "2026-12-01T10:00:00Z",
    topic: "Choosing a course",
    notes: "Compared course outlines and design pathways.",
    nextStep: "Review two course descriptions.",
  },
  {
    id: GUIDANCE_SESSION.nb.jordan,
    tenantId: NB,
    learnerId: LEARNER.nbJordan,
    counsellorStaffProfileId: GATE_STAFF.nb,
    at: "2026-11-18T10:00:00Z",
    topic: "Interview practice",
    notes: "Practised describing a project outcome.",
    nextStep: "Prepare a short project summary.",
  },
  {
    id: GUIDANCE_SESSION.nb.sofia,
    tenantId: NB,
    learnerId: LEARNER.nbSofia,
    counsellorStaffProfileId: GATE_STAFF.nb,
    at: "2026-12-02T10:00:00Z",
    topic: "Exploring research roles",
    notes: null,
    nextStep: null,
  },
];

export const RESUME_REVIEWS: readonly ResumeReview[] = [
  {
    id: RESUME_REVIEW.rv.mia,
    tenantId: RV,
    learnerId: LEARNER.rvMia,
    applicationId: null,
    aiGenerated: true,
    suggestions: [{ section: "Skills", suggestion: "Include a relevant school project." }],
    reasons: ["Project examples illustrate skills."],
    createdAt,
  },
  {
    id: RESUME_REVIEW.nb.jordan,
    tenantId: NB,
    learnerId: LEARNER.nbJordan,
    applicationId: PLACEMENT_APPLICATION.nb.jordan,
    aiGenerated: true,
    suggestions: [{ section: "Projects", suggestion: "Add a project outcome." }],
    reasons: ["Clear outcomes help explain project experience."],
    createdAt: "2026-11-16T09:00:00Z",
  },
];

export const JOB_MATCHES: readonly JobMatch[] = [
  {
    id: JOB_MATCH.rv.mia,
    tenantId: RV,
    learnerId: LEARNER.rvMia,
    driveId: PLACEMENT_DRIVE.rv.careers,
    aiGenerated: true,
    band: "possible",
    reasons: ["The workshop aligns with stated design interests."],
    decision: "pending",
    decidedByStaffProfileId: null,
    decidedAt: null,
    createdAt,
  },
  {
    id: JOB_MATCH.nb.jordan,
    tenantId: NB,
    learnerId: LEARNER.nbJordan,
    driveId: PLACEMENT_DRIVE.nb.graduate,
    aiGenerated: true,
    band: "strong",
    reasons: ["The programme and analytical skills align with the role."],
    decision: "shown",
    decidedByStaffProfileId: GATE_STAFF.nb,
    decidedAt: "2026-11-14T10:00:00Z",
    createdAt,
  },
  {
    id: JOB_MATCH.nb.sofia,
    tenantId: NB,
    learnerId: LEARNER.nbSofia,
    driveId: PLACEMENT_DRIVE.nb.research,
    aiGenerated: true,
    band: "weak",
    reasons: ["The role has limited overlap with stated career interests."],
    decision: "dismissed",
    decidedByStaffProfileId: GATE_STAFF.nb,
    decidedAt: "2026-11-14T10:00:00Z",
    createdAt,
  },
];
