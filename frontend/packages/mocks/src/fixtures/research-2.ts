import type {
  ResearchEthicsApproval,
  ResearchPublication,
  ResearchPublicationAuthor,
} from "@nexus/contracts";
import { STAFF_EMPLOYMENTS } from "./hr";
import { LEARNER } from "./ids-stage3";
import { STAFF_EMPLOYMENT as STAFF } from "./ids-stage5-people";
import {
  RESEARCH_ETHICS_APPROVAL as ETHICS,
  RESEARCH_FILE as FILE,
  RESEARCH_PROJECT as PROJECT,
  RESEARCH_PUBLICATION as PUB,
} from "./ids-stage5-research";
import { RESEARCH_PROJECTS } from "./research";
import { CREATED_AT, UPDATED_AT } from "./tenants";

const stamps = { createdAt: CREATED_AT, updatedAt: UPDATED_AT } as const;

function staffProfileId(employmentId: string): string {
  const row = STAFF_EMPLOYMENTS.find((staff) => staff.id === employmentId);
  if (!row) throw new Error(`Missing staff employment ${employmentId}`);
  return row.staffProfileId;
}

const NB_ROBERT = staffProfileId(STAFF.nbRobert);
const NB_ELENA = staffProfileId(STAFF.nbElena);
const NB_MARCUS = staffProfileId(STAFF.nbMarcus);
const AX_KARTHIK = staffProfileId(STAFF.axKarthik);
const AX_MEENA = staffProfileId(STAFF.axMeena);
const AX_SURESH = staffProfileId(STAFF.axSuresh);

const staffAuthor = (order: number, id: string): ResearchPublicationAuthor => ({
  order,
  staffProfileId: id,
  learnerId: null,
  externalName: null,
});

const learnerAuthor = (order: number, id: string): ResearchPublicationAuthor => ({
  order,
  staffProfileId: null,
  learnerId: id,
  externalName: null,
});

const externalAuthor = (order: number, externalName: string): ResearchPublicationAuthor => ({
  order,
  staffProfileId: null,
  learnerId: null,
  externalName,
});

type PubSpec = Omit<
  ResearchPublication,
  "tenantId" | "institutionId" | "projectId" | "createdAt" | "updatedAt"
>;

function publication(projectId: string, spec: PubSpec): ResearchPublication {
  const project = RESEARCH_PROJECTS.find((row) => row.id === projectId);
  if (!project) throw new Error(`Missing research project ${projectId}`);
  return {
    ...spec,
    tenantId: project.tenantId,
    institutionId: project.institutionId,
    projectId: project.id,
    ...stamps,
  };
}

export const RESEARCH_PUBLICATIONS: readonly ResearchPublication[] = [
  publication(PROJECT.nbActive, {
    id: PUB.nbJournal,
    kind: "journal_article",
    title: "Energy-Aware Queue Scheduling on Campus Teaching Clusters",
    venue: "Journal of Computing Systems Education",
    status: "published",
    doi: "10.5555/nb.2026.0101",
    publishedOn: "2026-10-15",
    authors: [staffAuthor(1, NB_ELENA), staffAuthor(2, NB_MARCUS)],
    fileId: FILE.nbJournalPdf,
    openAccess: true,
  }),
  publication(PROJECT.nbActive, {
    id: PUB.nbConference,
    kind: "conference_paper",
    title: "Measured Power Profiles for Undergraduate Batch Workloads",
    venue: "International Symposium on Green Computing Education",
    status: "accepted",
    doi: null,
    publishedOn: null,
    authors: [staffAuthor(1, NB_ELENA), learnerAuthor(2, LEARNER.nbJordan)],
    fileId: FILE.nbConfPreprint,
    openAccess: true,
  }),
  publication(PROJECT.nbCompleted, {
    id: PUB.nbBook,
    kind: "book",
    title: "Diagnostic Compilers in First-Year Curricula",
    venue: "Northbridge Academic Press",
    status: "published",
    doi: "10.5555/nb.2026.0201",
    publishedOn: "2026-11-12",
    authors: [staffAuthor(1, NB_MARCUS), staffAuthor(2, NB_ROBERT)],
    fileId: null,
    openAccess: false,
  }),
  publication(PROJECT.nbCompleted, {
    id: PUB.nbChapter,
    kind: "book_chapter",
    title: "Readable Syntax Recovery in Teaching Parsers",
    venue: "Handbook of Programming Pedagogy",
    status: "submitted",
    doi: null,
    publishedOn: null,
    authors: [staffAuthor(1, NB_MARCUS), externalAuthor(2, "Dr. Hannah Lind")],
    fileId: null,
    openAccess: false,
  }),
  publication(PROJECT.nbActive, {
    id: PUB.nbThesis,
    kind: "thesis",
    title: "Thermal-Aware Scheduling Heuristics for Shared Lab Nodes",
    venue: "Northbridge University Department of Computer Science",
    status: "draft",
    doi: null,
    publishedOn: null,
    authors: [learnerAuthor(1, LEARNER.nbSofia), staffAuthor(2, NB_ELENA)],
    fileId: null,
    openAccess: true,
  }),
  publication(PROJECT.nbActive, {
    id: PUB.nbDataset,
    kind: "dataset",
    title: "Synthetic Cluster Telemetry Traces (2026 Release)",
    venue: "Northbridge Open Research Repository",
    status: "published",
    doi: "10.5555/nb.2026.0301",
    publishedOn: "2026-11-05",
    authors: [staffAuthor(1, NB_ELENA), staffAuthor(2, NB_ROBERT)],
    fileId: FILE.nbDatasetArchive,
    openAccess: true,
  }),
  publication(PROJECT.axActive, {
    id: PUB.axReport,
    kind: "report",
    title: "Worked-Example Sequencing Outcomes in Mechanics Cohorts",
    venue: "Apex Instructional Research Series",
    status: "published",
    doi: null,
    publishedOn: "2026-10-28",
    authors: [staffAuthor(1, AX_MEENA), staffAuthor(2, AX_SURESH)],
    fileId: FILE.axReportPdf,
    openAccess: true,
  }),
  publication(PROJECT.axActive, {
    id: PUB.axOther,
    kind: "other",
    title: "Mechanics Problem-Set Difficulty Calibration Notes",
    venue: null,
    status: "rejected",
    doi: null,
    publishedOn: null,
    authors: [staffAuthor(1, AX_MEENA), staffAuthor(2, AX_KARTHIK)],
    fileId: null,
    openAccess: false,
  }),
];

type EthicsNullable =
  | "reference"
  | "submittedAt"
  | "decidedByStaffProfileId"
  | "decidedAt"
  | "conditions"
  | "validFrom"
  | "validUntil"
  | "decisionFileId";

type EthicsSpec = Omit<
  ResearchEthicsApproval,
  "tenantId" | "projectId" | "createdAt" | "updatedAt" | EthicsNullable
> &
  Partial<Pick<ResearchEthicsApproval, EthicsNullable>>;

function ethics(projectId: string, spec: EthicsSpec): ResearchEthicsApproval {
  const project = RESEARCH_PROJECTS.find((row) => row.id === projectId);
  if (!project) throw new Error(`Missing research project ${projectId}`);
  return {
    tenantId: project.tenantId,
    projectId: project.id,
    reference: null,
    submittedAt: null,
    decidedByStaffProfileId: null,
    decidedAt: null,
    conditions: null,
    validFrom: null,
    validUntil: null,
    decisionFileId: null,
    ...spec,
    ...stamps,
  };
}

/** Procedural ethics records only: opaque D126 file IDs and no participant data (V-2). */
export const RESEARCH_ETHICS_APPROVALS: readonly ResearchEthicsApproval[] = [
  ethics(PROJECT.nbActive, {
    id: ETHICS.nbApproved,
    committeeName: "Northbridge Institutional Review Board",
    reference: "NB-IRB-2026-014",
    riskLevel: "low",
    involvesHumanParticipants: true,
    involvesMinors: false,
    status: "approved",
    submittedAt: "2026-09-02T10:00:00Z",
    decidedByStaffProfileId: NB_ROBERT,
    decidedAt: "2026-09-08T14:00:00Z",
    validFrom: "2026-09-09",
    validUntil: "2027-05-10",
    decisionFileId: FILE.nbEthicsApproved,
  }),
  ethics(PROJECT.nbProposed, {
    id: ETHICS.nbConditional,
    committeeName: "Northbridge Institutional Review Board",
    reference: "NB-IRB-2026-021",
    riskLevel: "moderate",
    involvesHumanParticipants: true,
    involvesMinors: false,
    status: "approved_with_conditions",
    submittedAt: "2026-09-18T09:30:00Z",
    decidedByStaffProfileId: NB_MARCUS,
    decidedAt: "2026-09-24T15:00:00Z",
    conditions: "Maintain aggregate-only telemetry logs and submit a mid-year protocol review.",
    validFrom: "2026-09-25",
    validUntil: "2027-05-10",
    decisionFileId: FILE.nbEthicsConditional,
  }),
  ethics(PROJECT.nbCompleted, {
    id: ETHICS.nbExpired,
    committeeName: "Northbridge Institutional Review Board",
    reference: "NB-IRB-2026-005",
    riskLevel: "minimal",
    involvesHumanParticipants: false,
    involvesMinors: false,
    status: "expired",
    submittedAt: "2026-08-25T11:00:00Z",
    decidedByStaffProfileId: NB_ELENA,
    decidedAt: "2026-08-28T16:00:00Z",
    validFrom: "2026-08-29",
    validUntil: "2026-10-31",
    decisionFileId: FILE.nbEthicsExpired,
  }),
  ethics(PROJECT.nbProposed, {
    id: ETHICS.nbDraft,
    committeeName: "Northbridge Institutional Review Board",
    riskLevel: "high",
    involvesHumanParticipants: true,
    involvesMinors: true,
    status: "draft",
  }),
  ethics(PROJECT.axActive, {
    id: ETHICS.axSubmitted,
    committeeName: "Apex Academic Ethics Committee",
    reference: "AX-ETH-2026-009",
    riskLevel: "low",
    involvesHumanParticipants: true,
    involvesMinors: true,
    status: "submitted",
    submittedAt: "2026-10-05T08:00:00Z",
  }),
  ethics(PROJECT.axWithdrawn, {
    id: ETHICS.axRejected,
    committeeName: "Apex Academic Ethics Committee",
    reference: "AX-ETH-2026-004",
    riskLevel: "high",
    involvesHumanParticipants: true,
    involvesMinors: true,
    status: "rejected",
    submittedAt: "2026-09-12T09:00:00Z",
    decidedByStaffProfileId: AX_KARTHIK,
    decidedAt: "2026-09-19T11:00:00Z",
    decisionFileId: FILE.axEthicsRejected,
  }),
  ethics(PROJECT.axWithdrawn, {
    id: ETHICS.axWithdrawn,
    committeeName: "Apex Academic Ethics Committee",
    reference: "AX-ETH-2026-007",
    riskLevel: "moderate",
    involvesHumanParticipants: true,
    involvesMinors: false,
    status: "withdrawn",
    submittedAt: "2026-09-25T10:00:00Z",
  }),
];
