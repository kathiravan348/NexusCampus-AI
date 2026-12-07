import * as C from "@nexus/contracts";
import { expect, it } from "vitest";
import { PROGRAMS } from "./academics";
import * as A from "./accreditation";
import * as A2 from "./accreditation-2";
import { ACADEMIC_CALENDARS } from "./calendars";
import { LESSON_PLANS, OUTCOME_FRAMEWORKS } from "./curriculum";
import { POSITIONS, STAFF_EMPLOYMENTS } from "./hr";
import { TENANT } from "./ids";
import { ASSETS } from "./inventory";
import { LEARNERS } from "./learner-records";
import { PEOPLE } from "./people";
import * as R from "./research";
import * as R2 from "./research-2";
import { ROLE_PROFILES } from "./role-profiles";
import { CAMPUSES, DEMO_TENANTS, INSTITUTIONS } from "./tenants";

type TenantRow = { tenantId: string; id: string };
type Parser = { safeParse(value: unknown): { error?: unknown } };

const sets: [string, Parser, readonly { id: string; tenantId?: string | null }[]][] = [
  ["research projects", C.ResearchProjectSchema, R.RESEARCH_PROJECTS],
  ["research grants", C.ResearchGrantSchema, R.RESEARCH_GRANTS],
  ["research budget lines", C.ResearchBudgetLineSchema, R.RESEARCH_BUDGET_LINES],
  ["research publications", C.ResearchPublicationSchema, R2.RESEARCH_PUBLICATIONS],
  ["research ethics approvals", C.ResearchEthicsApprovalSchema, R2.RESEARCH_ETHICS_APPROVALS],
  ["accreditation frameworks", C.AccreditationFrameworkSchema, A.ACCREDITATION_FRAMEWORKS],
  ["accreditation criteria", C.AccreditationCriterionSchema, A.ACCREDITATION_CRITERIA],
  [
    "accreditation evidence links",
    C.AccreditationEvidenceLinkSchema,
    A2.ACCREDITATION_EVIDENCE_LINKS,
  ],
  [
    "accreditation self-study reports",
    C.AccreditationSelfStudyReportSchema,
    A2.ACCREDITATION_SELF_STUDY_REPORTS,
  ],
];

const EVIDENCE_SOURCES: Record<string, readonly TenantRow[]> = {
  outcome_framework: OUTCOME_FRAMEWORKS,
  lesson_plan: LESSON_PLANS,
  program: PROGRAMS,
  position: POSITIONS,
  asset: ASSETS,
  research_project: R.RESEARCH_PROJECTS,
  research_publication: R2.RESEARCH_PUBLICATIONS,
};

function ref<T extends TenantRow>(rows: readonly T[], id: string, tenantId: string): T {
  const row = rows.find((candidate) => candidate.id === id && candidate.tenantId === tenantId);
  if (!row) throw new Error(`Missing fixture reference ${id} in ${tenantId}`);
  return row;
}

function staffRef(id: string | null, tenantId: string) {
  if (id === null) return;
  const profile = ref(ROLE_PROFILES, id, tenantId);
  expect(profile.kind).toBe("staff");
  ref(INSTITUTIONS, profile.institutionId, tenantId);
  if (profile.campusId) {
    expect(ref(CAMPUSES, profile.campusId, tenantId).institutionId).toBe(profile.institutionId);
  }
  expect(
    STAFF_EMPLOYMENTS.some((row) => row.staffProfileId === id && row.tenantId === tenantId),
  ).toBe(true);
}

const unique = (keys: readonly string[]) => expect(new Set(keys).size).toBe(keys.length);
const coversSet = <T>(values: Iterable<T>, expected: readonly T[]) =>
  expect(new Set(values)).toEqual(new Set(expected));
const covers = <T, K extends keyof T>(rows: readonly T[], key: K, expected: readonly T[K][]) =>
  coversSet(
    rows.map((row) => row[key]),
    expected,
  );

function datesInYear(tenantId: string, ...values: (string | null)[]) {
  const calendar = ACADEMIC_CALENDARS.find((row) => row.tenantId === tenantId);
  if (!calendar) throw new Error(`Missing calendar for ${tenantId}`);
  for (const value of values) {
    if (value === null) continue;
    const date = value.slice(0, 10);
    expect(date >= calendar.startsOn && date <= calendar.endsOn, `${tenantId}: ${date}`).toBe(true);
  }
}

function opaqueFileId(fileId: string | null) {
  if (fileId !== null) expect(fileId).toMatch(/^[^:/\\\s]+$/);
}

it.each(sets)("%s parse, have unique IDs, and contain no URLs or emails", (name, schema, rows) => {
  expect(rows.length).toBeGreaterThan(0);
  unique(rows.map((row) => row.id));
  for (const row of rows) {
    if (row.tenantId !== undefined && row.tenantId !== null) {
      expect(DEMO_TENANTS.some((tenant) => tenant.tenantId === row.tenantId)).toBe(true);
    }
    expect(schema.safeParse(row).error, row.id ?? name).toBeUndefined();
    expect(JSON.stringify(row), row.id ?? name).not.toMatch(/(?:[a-z][a-z\d+.-]*:\/\/|www\.|@)/i);
  }
});

it("covers required tenants and every research and accreditation variant", () => {
  const researchTenants = [TENANT.northbridge, TENANT.apex];
  const researchSets: readonly (readonly { tenantId: string }[])[] = [
    R.RESEARCH_PROJECTS,
    R.RESEARCH_GRANTS,
    R.RESEARCH_BUDGET_LINES,
    R2.RESEARCH_PUBLICATIONS,
    R2.RESEARCH_ETHICS_APPROVALS,
  ];
  for (const rows of researchSets) covers(rows, "tenantId", researchTenants);
  const accTenants = [TENANT.riverside, TENANT.northbridge, TENANT.apex];
  covers(A2.ACCREDITATION_EVIDENCE_LINKS, "tenantId", accTenants);
  covers(A2.ACCREDITATION_SELF_STUDY_REPORTS, "tenantId", accTenants);
  covers(R.RESEARCH_PROJECTS, "status", ["proposed", "active", "completed", "withdrawn"]);
  coversSet(
    R.RESEARCH_PROJECTS.flatMap((row) => row.team.map((member) => member.role)),
    ["principal_investigator", "co_investigator", "researcher", "assistant"],
  );
  covers(R.RESEARCH_GRANTS, "status", ["drafting", "submitted", "awarded", "declined", "closed"]);
  covers(R.RESEARCH_BUDGET_LINES, "category", [
    "staff",
    "equipment",
    "consumables",
    "travel",
    "overhead",
    "other",
  ]);
  covers(R2.RESEARCH_PUBLICATIONS, "kind", [
    "journal_article",
    "conference_paper",
    "book",
    "book_chapter",
    "thesis",
    "report",
    "dataset",
    "other",
  ]);
  covers(R2.RESEARCH_PUBLICATIONS, "status", [
    "draft",
    "submitted",
    "accepted",
    "published",
    "rejected",
  ]);
  covers(R2.RESEARCH_ETHICS_APPROVALS, "riskLevel", ["minimal", "low", "moderate", "high"]);
  covers(R2.RESEARCH_ETHICS_APPROVALS, "status", [
    "draft",
    "submitted",
    "approved",
    "approved_with_conditions",
    "rejected",
    "expired",
    "withdrawn",
  ]);
  covers(A.ACCREDITATION_FRAMEWORKS, "status", C.AccreditationFrameworkStatusSchema.options);
  covers(A2.ACCREDITATION_EVIDENCE_LINKS, "status", C.AccreditationEvidenceStatusSchema.options);
  covers(
    A2.ACCREDITATION_SELF_STUDY_REPORTS,
    "status",
    C.AccreditationSelfStudyStatusSchema.options,
  );
});

it("links research projects, grants, budget lines, publications and ethics per tenant", () => {
  for (const project of R.RESEARCH_PROJECTS) {
    ref(INSTITUTIONS, project.institutionId, project.tenantId);
    for (const member of project.team) staffRef(member.staffProfileId, project.tenantId);
    for (const learnerId of project.learnerIds) ref(LEARNERS, learnerId, project.tenantId);
    datesInYear(project.tenantId, project.startOn, project.endOn);
  }
  const budgetByGrant = new Map<string, { budget: number; spent: number }>();
  for (const grant of R.RESEARCH_GRANTS) {
    const project = ref(R.RESEARCH_PROJECTS, grant.projectId, grant.tenantId);
    const institution = ref(INSTITUTIONS, project.institutionId, grant.tenantId);
    expect(grant.currency).toBe(institution.locale.currency);
    opaqueFileId(grant.agreementFileId);
    datesInYear(grant.tenantId, grant.submittedAt, grant.awardedOn, grant.startsOn, grant.endsOn);
  }
  for (const line of R.RESEARCH_BUDGET_LINES) {
    const grant = ref(R.RESEARCH_GRANTS, line.grantId, line.tenantId);
    expect(line.currency).toBe(grant.currency);
    expect(grant.awardedAmount).not.toBeNull();
    expect(line.spentAmount).toBeLessThanOrEqual(line.budgetAmount);
    const totals = budgetByGrant.get(grant.id) ?? { budget: 0, spent: 0 };
    totals.budget += line.budgetAmount;
    totals.spent += line.spentAmount;
    budgetByGrant.set(grant.id, totals);
  }
  for (const [grantId, totals] of budgetByGrant) {
    const grant = R.RESEARCH_GRANTS.find((row) => row.id === grantId);
    expect(totals.budget).toBeLessThanOrEqual(grant?.awardedAmount ?? 0);
    expect(totals.spent).toBeLessThanOrEqual(grant?.awardedAmount ?? 0);
  }
  for (const pub of R2.RESEARCH_PUBLICATIONS) {
    ref(INSTITUTIONS, pub.institutionId, pub.tenantId);
    const project = pub.projectId ? ref(R.RESEARCH_PROJECTS, pub.projectId, pub.tenantId) : null;
    if (project) expect(project.institutionId).toBe(pub.institutionId);
    for (const author of pub.authors) {
      staffRef(author.staffProfileId, pub.tenantId);
      if (author.staffProfileId && project) {
        expect(project.team.some((m) => m.staffProfileId === author.staffProfileId)).toBe(true);
      }
      if (author.learnerId) {
        ref(LEARNERS, author.learnerId, pub.tenantId);
        if (project) expect(project.learnerIds).toContain(author.learnerId);
      }
    }
    opaqueFileId(pub.fileId);
    datesInYear(pub.tenantId, pub.publishedOn);
  }
  for (const approval of R2.RESEARCH_ETHICS_APPROVALS) {
    ref(R.RESEARCH_PROJECTS, approval.projectId, approval.tenantId);
    staffRef(approval.decidedByStaffProfileId, approval.tenantId);
    opaqueFileId(approval.decisionFileId);
    datesInYear(
      approval.tenantId,
      approval.submittedAt,
      approval.decidedAt,
      approval.validFrom,
      approval.validUntil,
    );
  }
});

it("links accreditation frameworks, criteria, evidence sources and self-study sections", () => {
  const criteriaById = new Map(A.ACCREDITATION_CRITERIA.map((row) => [row.id, row]));
  const frameworksById = new Map(A.ACCREDITATION_FRAMEWORKS.map((row) => [row.id, row]));
  const fullNames = PEOPLE.flatMap((person) =>
    person.preferredName ? [person.legalName, person.preferredName] : [person.legalName],
  );
  for (const criterion of A.ACCREDITATION_CRITERIA) {
    expect(frameworksById.has(criterion.frameworkId)).toBe(true);
    if (criterion.parentId !== null) {
      expect(criteriaById.get(criterion.parentId)?.frameworkId).toBe(criterion.frameworkId);
    }
  }
  const usedEntities = new Set<string>();
  for (const link of A2.ACCREDITATION_EVIDENCE_LINKS) {
    const institution = ref(INSTITUTIONS, link.institutionId, link.tenantId);
    const criterion = criteriaById.get(link.criterionId);
    const fw = criterion ? frameworksById.get(criterion.frameworkId) : undefined;
    expect(fw?.tenantId === null || fw?.tenantId === link.tenantId).toBe(true);
    expect(fw?.institutionTypes).toContain(institution.type);
    staffRef(link.reviewedByStaffProfileId, link.tenantId);
    datesInYear(link.tenantId, link.reviewedAt);
    opaqueFileId(link.fileId);
    if (link.sourceRef) {
      const targetRows = EVIDENCE_SOURCES[link.sourceRef.entity];
      expect(targetRows, link.sourceRef.entity).toBeDefined();
      if (targetRows) ref(targetRows, link.sourceRef.id, link.tenantId);
      usedEntities.add(link.sourceRef.entity);
    }
    for (const name of fullNames) expect(link.summary).not.toContain(name);
  }
  coversSet(usedEntities, Object.keys(EVIDENCE_SOURCES));
  expect(A2.ACCREDITATION_EVIDENCE_LINKS.some((r) => r.sourceRef === null && r.fileId)).toBe(true);
  expect(A2.ACCREDITATION_EVIDENCE_LINKS.some((r) => r.sourceRef && r.fileId)).toBe(true);

  let aiSectionCount = 0;
  for (const report of A2.ACCREDITATION_SELF_STUDY_REPORTS) {
    const institution = ref(INSTITUTIONS, report.institutionId, report.tenantId);
    const fw = frameworksById.get(report.frameworkId);
    expect(fw?.tenantId === null || fw?.tenantId === report.tenantId).toBe(true);
    expect(fw?.institutionTypes).toContain(institution.type);
    staffRef(report.approvedByStaffProfileId, report.tenantId);
    datesInYear(report.tenantId, report.approvedAt, report.submittedAt);
    opaqueFileId(report.outputFileId);
    for (const sec of report.sections) {
      expect(criteriaById.get(sec.criterionId)?.frameworkId).toBe(report.frameworkId);
      staffRef(sec.reviewedByStaffProfileId, report.tenantId);
      datesInYear(report.tenantId, sec.reviewedAt);
      if (sec.aiDrafted) {
        aiSectionCount += 1;
        expect(sec.reviewedByStaffProfileId).not.toBeNull();
      }
      for (const name of fullNames) expect(sec.body).not.toContain(name);
    }
  }
  expect(aiSectionCount).toBeGreaterThan(0);
});
