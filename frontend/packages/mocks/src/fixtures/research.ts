import type { ResearchBudgetLine, ResearchGrant, ResearchProject } from "@nexus/contracts";
import { STAFF_EMPLOYMENTS } from "./hr";
import { INSTITUTION, TENANT } from "./ids";
import { LEARNER } from "./ids-stage3";
import { STAFF_EMPLOYMENT as STAFF } from "./ids-stage5-people";
import {
  RESEARCH_BUDGET_LINE as LINE,
  RESEARCH_FILE as FILE,
  RESEARCH_GRANT as GRANT,
  RESEARCH_PROJECT as PROJECT,
} from "./ids-stage5-research";
import { CREATED_AT, INSTITUTIONS, UPDATED_AT } from "./tenants";

const stamps = { createdAt: CREATED_AT, updatedAt: UPDATED_AT } as const;

function staffProfileId(employmentId: string): string {
  const row = STAFF_EMPLOYMENTS.find((staff) => staff.id === employmentId);
  if (!row) throw new Error(`Missing staff employment ${employmentId}`);
  return row.staffProfileId;
}

function currencyFor(tenantId: string): string {
  const inst = INSTITUTIONS.find((row) => row.tenantId === tenantId);
  if (!inst) throw new Error(`Missing institution for ${tenantId}`);
  return inst.locale.currency;
}

const NB_ROBERT = staffProfileId(STAFF.nbRobert);
const NB_ELENA = staffProfileId(STAFF.nbElena);
const NB_MARCUS = staffProfileId(STAFF.nbMarcus);
const AX_KARTHIK = staffProfileId(STAFF.axKarthik);
const AX_MEENA = staffProfileId(STAFF.axMeena);
const AX_SURESH = staffProfileId(STAFF.axSuresh);

export const RESEARCH_PROJECTS: readonly ResearchProject[] = [
  {
    id: PROJECT.nbActive,
    tenantId: TENANT.northbridge,
    institutionId: INSTITUTION.northbridge,
    code: "NB-RES-2026-01",
    title: "Adaptive Scheduling for Low-Power Computing Labs",
    summary: "Evaluates workload scheduling policies across undergraduate cluster hardware.",
    status: "active",
    startOn: "2026-09-01",
    endOn: "2027-05-01",
    team: [
      { staffProfileId: NB_ELENA, role: "principal_investigator" },
      { staffProfileId: NB_MARCUS, role: "co_investigator" },
      { staffProfileId: NB_ROBERT, role: "researcher" },
    ],
    learnerIds: [LEARNER.nbJordan, LEARNER.nbSofia],
    ...stamps,
  },
  {
    id: PROJECT.nbCompleted,
    tenantId: TENANT.northbridge,
    institutionId: INSTITUTION.northbridge,
    code: "NB-RES-2026-02",
    title: "Static Analysis Benchmarks for Introductory Compilers",
    summary: "Catalogues reproducible compiler diagnostics for core computer science courses.",
    status: "completed",
    startOn: "2026-08-25",
    endOn: "2026-11-30",
    team: [
      { staffProfileId: NB_MARCUS, role: "principal_investigator" },
      { staffProfileId: NB_ROBERT, role: "co_investigator" },
    ],
    learnerIds: [LEARNER.nbAiden],
    ...stamps,
  },
  {
    id: PROJECT.nbProposed,
    tenantId: TENANT.northbridge,
    institutionId: INSTITUTION.northbridge,
    code: "NB-RES-2026-03",
    title: "Privacy-Preserving Learning Telemetry Aggregation",
    summary: "Designs aggregate cohort metrics without storing individual activity records.",
    status: "proposed",
    startOn: "2027-01-20",
    endOn: null,
    team: [
      { staffProfileId: NB_ROBERT, role: "principal_investigator" },
      { staffProfileId: NB_ELENA, role: "researcher" },
    ],
    learnerIds: [],
    ...stamps,
  },
  {
    id: PROJECT.axActive,
    tenantId: TENANT.apex,
    institutionId: INSTITUTION.apex,
    code: "AX-RES-2026-01",
    title: "Worked-Example Sequencing in STEM Problem Solving",
    summary: "Compares structured scaffolding sequences across introductory mechanics modules.",
    status: "active",
    startOn: "2026-09-10",
    endOn: "2027-06-15",
    team: [
      { staffProfileId: AX_MEENA, role: "principal_investigator" },
      { staffProfileId: AX_SURESH, role: "assistant" },
      { staffProfileId: AX_KARTHIK, role: "co_investigator" },
    ],
    learnerIds: [LEARNER.axVijay],
    ...stamps,
  },
  {
    id: PROJECT.axWithdrawn,
    tenantId: TENANT.apex,
    institutionId: INSTITUTION.apex,
    code: "AX-RES-2026-02",
    title: "Timed Mock-Paper Calibration Across Regional Batches",
    summary: null,
    status: "withdrawn",
    startOn: "2026-09-15",
    endOn: null,
    team: [
      { staffProfileId: AX_SURESH, role: "principal_investigator" },
      { staffProfileId: AX_MEENA, role: "assistant" },
    ],
    learnerIds: [],
    ...stamps,
  },
];

type GrantOptional =
  | "sponsorReference"
  | "providerKey"
  | "awardedAmount"
  | "submittedAt"
  | "awardedOn"
  | "startsOn"
  | "endsOn"
  | "agreementFileId";

type GrantSpec = Omit<
  ResearchGrant,
  "tenantId" | "projectId" | "currency" | "createdAt" | "updatedAt" | GrantOptional
> &
  Partial<Pick<ResearchGrant, GrantOptional>>;

function grant(projectId: string, spec: GrantSpec): ResearchGrant {
  const project = RESEARCH_PROJECTS.find((row) => row.id === projectId);
  if (!project) throw new Error(`Missing research project ${projectId}`);
  return {
    tenantId: project.tenantId,
    projectId: project.id,
    currency: currencyFor(project.tenantId),
    sponsorReference: null,
    providerKey: null,
    awardedAmount: null,
    submittedAt: null,
    awardedOn: null,
    startsOn: null,
    endsOn: null,
    agreementFileId: null,
    ...spec,
    ...stamps,
  };
}

export const RESEARCH_GRANTS: readonly ResearchGrant[] = [
  grant(PROJECT.nbActive, {
    id: GRANT.nbAwarded,
    sponsorName: "National Computing Research Foundation",
    sponsorReference: "NCRF-2026-4410",
    providerKey: "nsf_portal",
    status: "awarded",
    requestedAmount: 15000000,
    awardedAmount: 12000000,
    submittedAt: "2026-09-02T14:00:00Z",
    awardedOn: "2026-09-20",
    startsOn: "2026-10-01",
    endsOn: "2027-05-01",
    agreementFileId: FILE.nbGrantAwarded,
  }),
  grant(PROJECT.nbCompleted, {
    id: GRANT.nbClosed,
    sponsorName: "Open Systems Education Trust",
    sponsorReference: "OSET-2026-118",
    providerKey: "foundation_grant",
    status: "closed",
    requestedAmount: 5000000,
    awardedAmount: 4500000,
    submittedAt: "2026-08-26T10:30:00Z",
    awardedOn: "2026-09-01",
    startsOn: "2026-09-05",
    endsOn: "2026-11-30",
    agreementFileId: FILE.nbGrantClosed,
  }),
  grant(PROJECT.nbProposed, {
    id: GRANT.nbSubmitted,
    sponsorName: "National Computing Research Foundation",
    sponsorReference: "NCRF-2026-5092",
    providerKey: "nsf_portal",
    status: "submitted",
    requestedAmount: 9500000,
    submittedAt: "2026-11-04T16:15:00Z",
  }),
  grant(PROJECT.axActive, {
    id: GRANT.axAwarded,
    sponsorName: "National Education Research Board",
    sponsorReference: "NERB-2026-087",
    providerKey: "anrf_portal",
    status: "awarded",
    requestedAmount: 100000000,
    awardedAmount: 85000000,
    submittedAt: "2026-09-12T06:30:00Z",
    awardedOn: "2026-09-28",
    startsOn: "2026-10-01",
    endsOn: "2027-06-15",
    agreementFileId: FILE.axGrantAwarded,
  }),
  grant(PROJECT.axActive, {
    id: GRANT.axDrafting,
    sponsorName: "Regional STEM Curriculum Council",
    status: "drafting",
    requestedAmount: 30000000,
  }),
  grant(PROJECT.axWithdrawn, {
    id: GRANT.axDeclined,
    sponsorName: "Regional STEM Curriculum Council",
    sponsorReference: "RSCC-2026-204",
    providerKey: "anrf_portal",
    status: "declined",
    requestedAmount: 40000000,
    submittedAt: "2026-09-18T08:00:00Z",
  }),
];

type LineTuple = readonly [
  id: string,
  grantId: string,
  category: ResearchBudgetLine["category"],
  label: string,
  budgetAmount: number,
  spentAmount: number,
];

function budgetLine([
  id,
  grantId,
  category,
  label,
  budgetAmount,
  spentAmount,
]: LineTuple): ResearchBudgetLine {
  const row = RESEARCH_GRANTS.find((candidate) => candidate.id === grantId);
  if (!row) throw new Error(`Missing research grant ${grantId}`);
  return {
    id,
    tenantId: row.tenantId,
    grantId: row.id,
    category,
    label,
    currency: row.currency,
    budgetAmount,
    spentAmount,
    ...stamps,
  };
}

const BUDGET_LINE_ROWS: readonly LineTuple[] = [
  [LINE.nbStaff, GRANT.nbAwarded, "staff", "Research assistant stipends", 5500000, 3200000],
  [LINE.nbEquipment, GRANT.nbAwarded, "equipment", "Low-power cluster nodes", 3500000, 2800000],
  [LINE.nbOverhead, GRANT.nbAwarded, "overhead", "Facilities overhead", 1800000, 900000],
  [LINE.nbTravel, GRANT.nbClosed, "travel", "Symposium travel", 2000000, 1950000],
  [LINE.nbOther, GRANT.nbClosed, "other", "Open-access archiving fees", 2500000, 2400000],
  [LINE.axStaff, GRANT.axAwarded, "staff", "Faculty research release time", 50000000, 24000000],
  [LINE.axConsumables, GRANT.axAwarded, "consumables", "Study booklets", 25000000, 12000000],
];

export const RESEARCH_BUDGET_LINES: readonly ResearchBudgetLine[] =
  BUDGET_LINE_ROWS.map(budgetLine);
