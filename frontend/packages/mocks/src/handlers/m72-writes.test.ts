import {
  AccreditationEvidenceLinkSchema,
  AccreditationSelfStudyReportSchema,
} from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, expect, it } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import {
  ACCREDITATION_CRITERION as CRITERION,
  ACCREDITATION_EVIDENCE_LINK as EVIDENCE,
  ACCREDITATION_FRAMEWORK as FRAMEWORK,
  ACCREDITATION_SELF_STUDY_REPORT as REPORT,
  INSTITUTION,
  PERSON,
  RESEARCH_PROJECT,
  ROLE_PROFILES,
  TENANT,
  USER,
} from "../fixtures";
import { server } from "../node";

const tenant = TENANT.northbridge;
const base = "http://localhost/api/v1";
const evidencePath = "/accreditation-evidence-links";
const reportPath = `/accreditation-self-study-reports/${REPORT.nbDrafting}`;
const reviewer = ROLE_PROFILES.find(
  (row) => row.tenantId === tenant && row.personId === PERSON.nbRobert && row.kind === "staff",
)!.id;
const evidence = {
  clientId: "c761d8a9-d638-4bfa-a24d-d4f5b022dbde",
  institutionId: INSTITUTION.northbridge,
  criterionId: CRITERION.heRes,
  sourceModule: "M71",
  sourceRef: { entity: "research_project", id: RESEARCH_PROJECT.nbActive },
  summary: "Private evidence summary for testing.",
};
const save = { criterionId: CRITERION.heCurr, body: "Confidential revised section for testing." };
const accept = { decision: "accepted" };
const toReview = { status: "in_review" };
const approve = { status: "approved" };
const toDraft = { status: "drafting" };
let sequence = 0;

function post(path: string, body: unknown, options: { user?: string; key?: string | null } = {}) {
  const { user = USER.nbRobert, key = `m72-${++sequence}` } = options;
  const headers: Record<string, string> = {
    [MOCK_HEADER.tenant]: tenant,
    [MOCK_HEADER.user]: user,
    "Content-Type": "application/json",
  };
  if (key !== null) headers["Idempotency-Key"] = key;
  return fetch(base + path, { method: "POST", headers, body: JSON.stringify(body) });
}

async function invalidField(response: Response, field: string, privateText?: string) {
  expect(response.status).toBe(422);
  const text = await response.text();
  expect(JSON.parse(text)).toMatchObject({
    error: { details: expect.arrayContaining([expect.objectContaining({ path: field })]) },
  });
  if (privateText) expect(text).not.toContain(privateText);
}

function preparedDraft() {
  const row = mockDb.accreditationSelfStudyReports.find(({ id }) => id === REPORT.nbDrafting)!;
  const section = row.sections[0]!;
  row.frameworkId = FRAMEWORK.globalHeActive;
  row.sections = [
    {
      ...section,
      criterionId: CRITERION.heCurr,
      aiDrafted: true,
      reviewedByStaffProfileId: reviewer,
      reviewedAt: row.updatedAt,
    },
    {
      ...section,
      criterionId: CRITERION.heRes,
      aiDrafted: true,
      reviewedByStaffProfileId: null,
      reviewedAt: null,
    },
  ];
  return row;
}

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(resetMockDb);
afterAll(() => server.close());

it("links tenant evidence once and validates institutions and framework ownership", async () => {
  const count = mockDb.accreditationEvidenceLinks.length;
  const options = { key: "evidence-create-replay" };
  const responses = await Promise.all([
    post(evidencePath, evidence, options),
    post(evidencePath, evidence, options),
  ]);
  for (const response of responses) expect(response.status).toBe(201);
  const created = AccreditationEvidenceLinkSchema.parse(await responses[0]!.json());
  expect(created).toMatchObject({
    tenantId: tenant,
    aiSuggested: false,
    status: "proposed",
    reviewedByStaffProfileId: null,
  });
  expect(await responses[1]!.json()).toEqual(created);
  const retry = await post(evidencePath, evidence);
  expect(retry.status).toBe(200);
  expect(await retry.json()).toEqual(created);
  expect(mockDb.accreditationEvidenceLinks).toHaveLength(count + 1);

  await invalidField(
    await post(evidencePath, { ...evidence, sourceRef: undefined }),
    "sourceRef",
    evidence.summary,
  );
  const oversize = evidence.summary.repeat(40);
  await invalidField(
    await post(evidencePath, { ...evidence, summary: oversize }),
    "summary",
    evidence.summary,
  );
  expect((await post(evidencePath, { ...evidence, institutionId: INSTITUTION.apex })).status).toBe(
    404,
  );
  expect((await post(evidencePath, { ...evidence, criterionId: CRITERION.axCurr })).status).toBe(
    404,
  );
  for (const id of [RESEARCH_PROJECT.axActive, "unknown-research-project"]) {
    const result = await post(evidencePath, {
      ...evidence,
      sourceRef: { ...evidence.sourceRef, id },
    });
    expect(result.status).toBe(404);
    const body = await result.text();
    expect(body).not.toContain(id);
    expect(body).not.toContain(evidence.summary);
  }
  expect((await post(evidencePath, { ...evidence, sourceModule: "M29" })).status).toBe(404);
  const newEvidence = { ...evidence, clientId: "f33ba230-de95-4e24-aea4-ce78f28e6de7" };
  expect(
    (await post(evidencePath, { ...newEvidence, criterionId: CRITERION.nbDraftLabs })).status,
  ).toBe(409);
  expect(mockDb.accreditationEvidenceLinks).toHaveLength(count + 1);
});

it("requires an active staff reviewer and records a final human decision on AI evidence", async () => {
  const path = `${evidencePath}/${EVIDENCE.nbPublication}/review`;
  const profile = mockDb.roleProfiles.find(({ id }) => id === reviewer)!;
  profile.status = "inactive";
  expect((await post(path, accept)).status).toBe(403);
  profile.status = "active";

  const options = { key: "evidence-review-replay" };
  const response = await post(path, accept, options);
  expect(response.status).toBe(200);
  const reviewed = AccreditationEvidenceLinkSchema.parse(await response.json());
  expect(reviewed).toMatchObject({
    aiSuggested: true,
    status: "accepted",
    reviewedByStaffProfileId: reviewer,
  });
  expect(reviewed.reviewedAt).not.toBeNull();
  const replay = await post(path, accept, options);
  expect(replay.status).toBe(200);
  expect(await replay.json()).toEqual(reviewed);
  const repeat = await post(path, { decision: "rejected" });
  expect(repeat.status).toBe(409);
  expect(await repeat.text()).not.toContain(reviewed.summary);
});

it("requires human review of AI drafts, clears edited section review data and freezes approved reports", async () => {
  const original = preparedDraft();
  await invalidField(
    await post(`${reportPath}/sections`, { ...save, criterionId: CRITERION.nbDraftLabs }),
    "criterionId",
    save.body,
  );
  await invalidField(
    await post(`${reportPath}/sections`, { ...save, body: save.body.repeat(550) }),
    "body",
    save.body,
  );
  const edited = await post(`${reportPath}/sections`, save);
  expect(edited.status).toBe(200);
  const draft = AccreditationSelfStudyReportSchema.parse(await edited.json());
  expect(draft.sections[0]).toMatchObject({
    body: save.body,
    aiDrafted: false,
    reviewedByStaffProfileId: null,
    reviewedAt: null,
  });
  expect(draft.sections[1]).toEqual(original.sections[1]);
  const added = await post(`${reportPath}/sections`, { ...save, criterionId: CRITERION.heStaff });
  expect(added.status).toBe(200);
  expect(AccreditationSelfStudyReportSchema.parse(await added.json()).sections).toHaveLength(3);

  expect((await post(`${reportPath}/status`, approve)).status).toBe(409);
  expect((await post(`${reportPath}/status`, toReview)).status).toBe(200);
  expect((await post(`${reportPath}/status`, toDraft)).status).toBe(200);
  expect((await post(`${reportPath}/status`, toReview)).status).toBe(200);
  expect((await post(`${reportPath}/status`, approve)).status).toBe(409);
  await invalidField(
    await post(`${reportPath}/sections/review`, { criterionId: CRITERION.heCurrMap }),
    "criterionId",
  );
  const reviewed = await post(`${reportPath}/sections/review`, { criterionId: CRITERION.heRes });
  expect(reviewed.status).toBe(200);
  expect(AccreditationSelfStudyReportSchema.parse(await reviewed.json()).sections[1]).toMatchObject(
    {
      aiDrafted: true,
      reviewedByStaffProfileId: reviewer,
    },
  );
  const approved = await post(`${reportPath}/status`, approve);
  expect(approved.status).toBe(200);
  expect(AccreditationSelfStudyReportSchema.parse(await approved.json())).toMatchObject({
    status: "approved",
    approvedByStaffProfileId: reviewer,
  });
  const editAfterApproval = await post(`${reportPath}/sections`, save);
  expect(editAfterApproval.status).toBe(409);
  expect(await editAfterApproval.text()).not.toContain(save.body);
  expect((await post(`${reportPath}/sections/review`, save)).status).toBe(422);
  expect(
    (await post(`${reportPath}/sections/review`, { criterionId: CRITERION.heRes })).status,
  ).toBe(409);
  expect((await post(`${reportPath}/status`, toDraft)).status).toBe(409);
  expect(
    (await post(`/accreditation-self-study-reports/${REPORT.nbSubmitted}/status`, toDraft)).status,
  ).toBe(409);
});

it.each([
  [CRITERION.axCurr, FRAMEWORK.axActive],
  ["missing-criterion", "missing-framework"],
])("hides records attached to invisible criterion %s", async (criterion, framework) => {
  const proposed = mockDb.accreditationEvidenceLinks.find(
    ({ id }) => id === EVIDENCE.nbPublication,
  )!;
  proposed.criterionId = criterion;
  const report = mockDb.accreditationSelfStudyReports.find(({ id }) => id === REPORT.nbDrafting)!;
  report.frameworkId = framework;
  expect((await post(`${evidencePath}/${proposed.id}/review`, accept)).status).toBe(404);
  expect((await post(`${reportPath}/sections`, save)).status).toBe(404);
  expect(
    (await post(`${reportPath}/sections/review`, { criterionId: CRITERION.nbDraftLabs })).status,
  ).toBe(404);
  expect((await post(`${reportPath}/status`, toReview)).status).toBe(404);
  expect(proposed.status).toBe("proposed");
  expect(report.status).toBe("drafting");
});

it("denies every write to readers and hides records owned by other tenants", async () => {
  const denied = { user: USER.nbElena };
  const calls = [
    [evidencePath, evidence],
    [`${evidencePath}/${EVIDENCE.nbPublication}/review`, accept],
    [`${reportPath}/sections`, save],
    [`${reportPath}/sections/review`, { criterionId: CRITERION.nbDraftLabs }],
    [`${reportPath}/status`, approve],
  ] as const;
  for (const [path, input] of calls) expect((await post(path, input, denied)).status).toBe(403);
  expect((await post(`${evidencePath}/${EVIDENCE.axResearchProject}/review`, accept)).status).toBe(
    404,
  );
  expect(
    (await post(`/accreditation-self-study-reports/${REPORT.axInReview}/status`, approve)).status,
  ).toBe(404);
  expect((await post(evidencePath, evidence, { key: null })).status).toBe(400);

  mockDb.entitlements = mockDb.entitlements.filter(
    (row) => !(row.tenantId === tenant && row.moduleId === "M72"),
  );
  for (const [path, input] of calls) {
    const response = await post(path, input);
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ error: { code: "module_disabled" } });
  }
});
