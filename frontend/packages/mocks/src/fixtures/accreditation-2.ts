import type {
  AccreditationEvidenceLink,
  AccreditationSelfStudyReport,
  AccreditationSelfStudySection,
} from "@nexus/contracts";
import { STAFF_EMPLOYMENTS } from "./hr";
import { INSTITUTION, TENANT } from "./ids";
import { PROGRAM } from "./ids-stage3";
import { LESSON_PLAN, OUTCOME_FRAMEWORK } from "./ids-stage4-learning";
import { POSITION, STAFF_EMPLOYMENT as STAFF } from "./ids-stage5-people";
import {
  ACCREDITATION_CRITERION as CRIT,
  ACCREDITATION_EVIDENCE_LINK as EV,
  ACCREDITATION_FILE as FILE,
  ACCREDITATION_FRAMEWORK as FW,
  ACCREDITATION_SELF_STUDY_REPORT as SSR,
  RESEARCH_PROJECT,
  RESEARCH_PUBLICATION,
} from "./ids-stage5-research";
import { ASSET } from "./ids-stage5-stock";
import { CREATED_AT, UPDATED_AT } from "./tenants";

const stamps = { createdAt: CREATED_AT, updatedAt: UPDATED_AT } as const;

function staffProfileId(employmentId: string): string {
  const row = STAFF_EMPLOYMENTS.find((staff) => staff.id === employmentId);
  if (!row) throw new Error(`Missing staff employment ${employmentId}`);
  return row.staffProfileId;
}

const NB_ROBERT = staffProfileId(STAFF.nbRobert);
const NB_ELENA = staffProfileId(STAFF.nbElena);
const RV_HELEN = staffProfileId(STAFF.rvHelen);
const RV_TOM = staffProfileId(STAFF.rvTom);
const AX_KARTHIK = staffProfileId(STAFF.axKarthik);
const AX_MEENA = staffProfileId(STAFF.axMeena);

const TENANT_ORG = {
  [TENANT.northbridge]: INSTITUTION.northbridge,
  [TENANT.riverside]: INSTITUTION.riversideSchool,
  [TENANT.apex]: INSTITUTION.apex,
} as const;
type AccTenantId = keyof typeof TENANT_ORG;

type EvidenceOptional = "fileId" | "reviewedByStaffProfileId" | "reviewedAt";
type EvidenceSpec = Omit<
  AccreditationEvidenceLink,
  "tenantId" | "institutionId" | "createdAt" | "updatedAt" | EvidenceOptional
> &
  Partial<Pick<AccreditationEvidenceLink, EvidenceOptional>>;

function evidence(tenantId: AccTenantId, spec: EvidenceSpec): AccreditationEvidenceLink {
  return {
    tenantId,
    institutionId: TENANT_ORG[tenantId],
    fileId: null,
    reviewedByStaffProfileId: null,
    reviewedAt: null,
    ...spec,
    ...stamps,
  };
}

/** Summaries describe institutional evidence only, never personal values (V-2, A-4). */
export const ACCREDITATION_EVIDENCE_LINKS: readonly AccreditationEvidenceLink[] = [
  evidence(TENANT.northbridge, {
    id: EV.nbOutcomeFramework,
    criterionId: CRIT.heCurrMap,
    sourceModule: "M29",
    sourceRef: { entity: "outcome_framework", id: OUTCOME_FRAMEWORK.nbProgramOutcomes },
    summary: "Approved computer science programme outcome framework for the 2026-27 cycle.",
    aiSuggested: false,
    status: "accepted",
    reviewedByStaffProfileId: NB_ROBERT,
    reviewedAt: "2026-09-10T10:00:00Z",
  }),
  evidence(TENANT.northbridge, {
    id: EV.nbResearchProject,
    criterionId: CRIT.heResOutputs,
    sourceModule: "M71",
    sourceRef: { entity: "research_project", id: RESEARCH_PROJECT.nbActive },
    fileId: FILE.nbResearchDossier,
    summary: "Active funded computing systems research project and supporting summary dossier.",
    aiSuggested: true,
    status: "accepted",
    reviewedByStaffProfileId: NB_ROBERT,
    reviewedAt: "2026-09-14T11:30:00Z",
  }),
  evidence(TENANT.northbridge, {
    id: EV.nbPublication,
    criterionId: CRIT.heResOutputs,
    sourceModule: "M71",
    sourceRef: { entity: "research_publication", id: RESEARCH_PUBLICATION.nbJournal },
    summary: "Published open-access journal article linked to the active computing project.",
    aiSuggested: true,
    status: "proposed",
  }),
  evidence(TENANT.northbridge, {
    id: EV.nbAsset,
    criterionId: CRIT.heStaff,
    sourceModule: "M57",
    sourceRef: { entity: "asset", id: ASSET.nbCentrifuge },
    summary: "Lab bench centrifuge asset register entry suggested for resource capacity review.",
    aiSuggested: true,
    status: "rejected",
    reviewedByStaffProfileId: NB_ELENA,
    reviewedAt: "2026-09-16T15:00:00Z",
  }),
  evidence(TENANT.riverside, {
    id: EV.rvOutcomeFramework,
    criterionId: CRIT.rvTeachPlan,
    sourceModule: "M29",
    sourceRef: { entity: "outcome_framework", id: OUTCOME_FRAMEWORK.rvStandards },
    summary: "Core curriculum standards framework mapped across school year levels.",
    aiSuggested: false,
    status: "accepted",
    reviewedByStaffProfileId: RV_HELEN,
    reviewedAt: "2026-09-18T09:00:00Z",
  }),
  evidence(TENANT.riverside, {
    id: EV.rvLessonPlan,
    criterionId: CRIT.rvTeachPlan,
    sourceModule: "M29",
    sourceRef: { entity: "lesson_plan", id: LESSON_PLAN.rvApproved },
    summary: "Approved autumn-term mathematics lesson plan aligned to published standards.",
    aiSuggested: true,
    status: "accepted",
    reviewedByStaffProfileId: RV_HELEN,
    reviewedAt: "2026-09-20T10:15:00Z",
  }),
  evidence(TENANT.riverside, {
    id: EV.rvPosition,
    criterionId: CRIT.rvLead,
    sourceModule: "M47",
    sourceRef: { entity: "position", id: POSITION.rvTeacher },
    summary: "Approved subject teacher staffing establishment record for academic delivery.",
    aiSuggested: false,
    status: "accepted",
    reviewedByStaffProfileId: RV_HELEN,
    reviewedAt: "2026-09-21T14:00:00Z",
  }),
  evidence(TENANT.riverside, {
    id: EV.rvFileOnly,
    criterionId: CRIT.rvLead,
    sourceModule: "M72",
    sourceRef: null,
    fileId: FILE.rvGovernancePack,
    summary: "Uploaded school self-evaluation summary pack for leadership criterion review.",
    aiSuggested: false,
    status: "proposed",
  }),
  evidence(TENANT.apex, {
    id: EV.axProgram,
    criterionId: CRIT.axCurr,
    sourceModule: "M15",
    sourceRef: { entity: "program", id: PROGRAM.apex },
    summary: "Active STEM coaching programme definition aligned with 2026-27 exam targets.",
    aiSuggested: false,
    status: "accepted",
    reviewedByStaffProfileId: AX_KARTHIK,
    reviewedAt: "2026-09-22T08:30:00Z",
  }),
  evidence(TENANT.apex, {
    id: EV.axResearchProject,
    criterionId: CRIT.axRes,
    sourceModule: "M71",
    sourceRef: { entity: "research_project", id: RESEARCH_PROJECT.axActive },
    summary: "Active worked-example sequencing study proposed as instructional research evidence.",
    aiSuggested: true,
    status: "proposed",
  }),
];

const section = (
  criterionId: string,
  body: string,
  aiDrafted: boolean,
  reviewedByStaffProfileId: string | null = null,
  reviewedAt: string | null = null,
): AccreditationSelfStudySection => ({
  criterionId,
  body,
  aiDrafted,
  reviewedByStaffProfileId,
  reviewedAt,
});

type ReportOptional = "approvedByStaffProfileId" | "approvedAt" | "submittedAt" | "outputFileId";
type ReportSpec = Omit<
  AccreditationSelfStudyReport,
  "tenantId" | "institutionId" | "createdAt" | "updatedAt" | ReportOptional
> &
  Partial<Pick<AccreditationSelfStudyReport, ReportOptional>>;

function report(tenantId: AccTenantId, spec: ReportSpec): AccreditationSelfStudyReport {
  return {
    tenantId,
    institutionId: TENANT_ORG[tenantId],
    approvedByStaffProfileId: null,
    approvedAt: null,
    submittedAt: null,
    outputFileId: null,
    ...spec,
    ...stamps,
  };
}

/** Self-study sections cite criteria and evidence links only, never personal values (A-4, A-5). */
export const ACCREDITATION_SELF_STUDY_REPORTS: readonly AccreditationSelfStudyReport[] = [
  report(TENANT.northbridge, {
    id: SSR.nbSubmitted,
    frameworkId: FW.globalHeActive,
    cycleLabel: "Cycle 2026-27",
    status: "submitted",
    sections: [
      section(
        CRIT.heCurrMap,
        `Criterion 1.1 cites ${EV.nbOutcomeFramework} for mapped degree outcomes.`,
        false,
        NB_ROBERT,
        "2026-10-05T14:00:00Z",
      ),
      section(
        CRIT.heResOutputs,
        `Criterion 2.1 cites ${EV.nbResearchProject} for active funded research outputs.`,
        true,
        NB_ELENA,
        "2026-10-06T15:00:00Z",
      ),
    ],
    approvedByStaffProfileId: NB_ROBERT,
    approvedAt: "2026-10-10T10:00:00Z",
    submittedAt: "2026-10-12T16:00:00Z",
    outputFileId: FILE.nbSelfStudyOutput,
  }),
  report(TENANT.riverside, {
    id: SSR.rvApproved,
    frameworkId: FW.rvActive,
    cycleLabel: "Inspection 2026-27",
    status: "approved",
    sections: [
      section(
        CRIT.rvTeachPlan,
        `Criterion 1.1 cites ${EV.rvOutcomeFramework} and ${EV.rvLessonPlan} for planning.`,
        true,
        RV_TOM,
        "2026-10-08T11:00:00Z",
      ),
      section(
        CRIT.rvLead,
        `Criterion 2 cites ${EV.rvPosition} for approved teaching headcount.`,
        false,
      ),
    ],
    approvedByStaffProfileId: RV_HELEN,
    approvedAt: "2026-10-15T09:30:00Z",
  }),
  report(TENANT.apex, {
    id: SSR.axInReview,
    frameworkId: FW.axActive,
    cycleLabel: "Quality Review 2026-27",
    status: "in_review",
    sections: [
      section(
        CRIT.axCurr,
        `Criterion 1 cites ${EV.axProgram} for the 2026-27 examination programme structure.`,
        true,
        AX_MEENA,
        "2026-10-14T08:00:00Z",
      ),
      section(
        CRIT.axRes,
        `Criterion 2 notes ${EV.axResearchProject} as proposed instructional research evidence.`,
        false,
      ),
    ],
  }),
  report(TENANT.northbridge, {
    id: SSR.nbDrafting,
    frameworkId: FW.nbDraft,
    cycleLabel: "Computing Pilot 2026-27",
    status: "drafting",
    sections: [
      section(
        CRIT.nbDraftLabs,
        "Criterion 1 outline prepared for initial computing laboratory readiness review.",
        false,
      ),
    ],
  }),
];
