import {
  ResearchEthicsApprovalSchema,
  ResearchGrantSchema,
  ResearchProjectSchema,
} from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, expect, it } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import {
  LEARNER,
  PERSON,
  RESEARCH_ETHICS_APPROVAL as ETHICS,
  RESEARCH_GRANT as GRANT,
  RESEARCH_PROJECT as PROJECT,
  ROLE_PROFILES,
  TENANT,
  USER,
  roleId,
} from "../fixtures";
import { server } from "../node";

const { northbridge: nb } = TENANT;
const BASE = "http://localhost/api/v1";
const staffId = (tenantId: string, personId: string) =>
  ROLE_PROFILES.find(
    (p) => p.tenantId === tenantId && p.personId === personId && p.kind === "staff",
  )!.id;

const NB_ROBERT = staffId(nb, PERSON.nbRobert);
const NB_ELENA = staffId(nb, PERSON.nbElena);
const NB_MARCUS = staffId(nb, PERSON.nbMarcus);
const AX_KARTHIK = staffId(TENANT.apex, PERSON.axKarthik);

let seq = 0;

function post(
  path: string,
  body?: unknown,
  opts: { userId?: string; tenantId?: string; key?: string | null } = {},
) {
  const { userId = USER.nbRobert, tenantId = nb, key = `k-m71-${++seq}` } = opts;
  const headers: Record<string, string> = {
    [MOCK_HEADER.tenant]: tenantId,
    [MOCK_HEADER.user]: userId,
  };
  if (key !== null) headers["Idempotency-Key"] = key;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  return fetch(`${BASE}${path}`, {
    method: "POST",
    headers,
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}

const projectPayload = {
  clientId: "11111111-1111-4111-8111-111111111111",
  code: "NB-RES-2027-01",
  title: "Confidential Solar Study Title",
  summary: "Private summary text",
  startOn: "2027-02-01",
  endOn: "2027-11-30",
  team: [
    { staffProfileId: NB_ROBERT, role: "principal_investigator" },
    { staffProfileId: NB_ELENA, role: "co_investigator" },
  ],
  learnerIds: [LEARNER.nbJordan],
};

const grantPayload = (overrides: Record<string, unknown> = {}) => ({
  clientId: "22222222-2222-4222-8222-222222222222",
  projectId: PROJECT.nbActive,
  sponsorName: "National Computing Research Foundation",
  currency: "USD",
  requestedAmount: 5_000_000,
  ...overrides,
});

const completed = { status: "completed", endOn: "2027-09-01" };
const withdrawn = { status: "withdrawn", endOn: null };
const submission = { sponsorReference: null };
const award = {
  outcome: "awarded",
  awardedAmount: 4_000_000,
  awardedOn: "2027-01-10",
  startsOn: "2027-02-01",
  endsOn: "2028-02-01",
};
const decline = {
  outcome: "declined",
  awardedAmount: null,
  awardedOn: null,
  startsOn: null,
  endsOn: null,
};
const approval = {
  decision: "approved",
  conditions: null,
  validFrom: "2027-01-01",
  validUntil: "2028-01-01",
};
const rejection = { decision: "rejected", conditions: null, validFrom: null, validUntil: null };

async function expectField(response: Response, path: string, privateText?: string) {
  expect(response.status).toBe(422);
  const body = await response.text();
  expect(JSON.parse(body)).toMatchObject({ error: { details: [{ path }] } });
  if (privateText) expect(body).not.toContain(privateText);
}

function grantEthicsDecideToTeacher() {
  const teacher = mockDb.roles.find((r) => r.id === roleId(nb, "teacher"))!;
  teacher.permissions = [...teacher.permissions, "m71.ethics.decide"];
}

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(resetMockDb);
afterAll(() => server.close());

it("proposes projects, dedupes clientId, validates team/learners/code and moves status", async () => {
  const projects = "/research-projects";
  const before = mockDb.researchProjects.length;
  const body = projectPayload;
  const options = { key: "idemp-proj-1" };
  const response = await post(projects, body, options);
  expect(response.status).toBe(201);
  const created = ResearchProjectSchema.parse(await response.json());
  expect(created).toMatchObject({ code: body.code, status: "proposed" });

  const replay = await post(projects, body, options);
  expect(replay.status).toBe(201);
  expect(await replay.json()).toEqual(created);
  const staff = mockDb.roleProfiles.find((profile) => profile.id === NB_ELENA)!;
  staff.status = "inactive";
  const duplicate = await post(projects, body);
  expect(duplicate.status).toBe(200);
  expect(await duplicate.json()).toEqual(created);
  const freshProject = { ...body, clientId: "33333333-3333-4333-8333-333333333333" };
  await expectField(await post(projects, freshProject), "team");
  staff.status = "active";
  expect((await post(projects, freshProject)).status).toBe(409);
  await expectField(
    await post(projects, {
      ...freshProject,
      team: body.team.map((member) => ({ ...member, role: "principal_investigator" })),
    }),
    "team",
    body.title,
  );
  await expectField(
    await post(projects, {
      ...body,
      team: [{ staffProfileId: AX_KARTHIK, role: "principal_investigator" }],
    }),
    "team",
  );
  await expectField(await post(projects, { ...body, learnerIds: [LEARNER.axVijay] }), "learnerIds");
  expect(mockDb.researchProjects).toHaveLength(before + 1);

  const statusPath = `${projects}/${created.id}/status`;
  expect((await post(statusPath, completed)).status).toBe(409);
  const activated = await post(statusPath, { status: "active", endOn: null });
  expect(activated.status).toBe(200);
  expect(ResearchProjectSchema.parse(await activated.json())).toMatchObject({
    status: "active",
    endOn: body.endOn,
  });
  await expectField(await post(statusPath, { ...completed, endOn: null }), "endOn");
  await expectField(await post(statusPath, { ...completed, endOn: "2027-01-01" }), "endOn");
  const finished = await post(statusPath, completed);
  expect(finished.status).toBe(200);
  expect(ResearchProjectSchema.parse(await finished.json())).toMatchObject(completed);
  expect((await post(statusPath, withdrawn)).status).toBe(409);
});

it("drafts, submits and records grant outcomes with guards and no echo", async () => {
  const grants = "/research-grants";
  const body = grantPayload();
  const created = await post(grants, body);
  expect(created.status).toBe(201);
  const draft = ResearchGrantSchema.parse(await created.json());
  expect(draft).toMatchObject({ status: "drafting", requestedAmount: body.requestedAmount });
  const duplicate = await post(grants, body);
  expect(duplicate.status).toBe(200);
  expect(await duplicate.json()).toEqual(draft);
  const count = mockDb.researchGrants.length;
  for (const projectId of [PROJECT.axActive, "unknown-project"]) {
    expect((await post(grants, { ...body, projectId })).status).toBe(404);
  }
  expect(mockDb.researchGrants).toHaveLength(count);
  const clientId = "77777777-7777-4777-8777-777777777777";
  expect((await post(grants, { ...body, clientId, projectId: PROJECT.nbCompleted })).status).toBe(
    409,
  );

  const submitPath = `${grants}/${draft.id}/submit`;
  const outcomePath = `${grants}/${draft.id}/outcome`;
  const sponsorReference = "SecretSponsorRef-998";
  const submit = await post(submitPath, { sponsorReference });
  expect(submit.status).toBe(200);
  const submitted = ResearchGrantSchema.parse(await submit.json());
  expect(submitted).toMatchObject({ status: "submitted", sponsorReference });
  expect(submitted.submittedAt).not.toBeNull();

  const again = await post(submitPath, { sponsorReference });
  expect(again.status).toBe(409);
  expect(await again.text()).not.toContain(sponsorReference);
  await expectField(
    await post(outcomePath, { ...award, awardedAmount: 5_000_001 }),
    "awardedAmount",
  );
  const declined = await post(outcomePath, decline);
  expect(declined.status).toBe(200);
  expect(ResearchGrantSchema.parse(await declined.json()).status).toBe("declined");
  expect((await post(outcomePath, award)).status).toBe(409);
});

it("submits ethics, blocks conflicted deciders, decides once and validates conditions", async () => {
  const path = `/research-ethics-approvals/${ETHICS.nbDraft}`;
  const submit = await post(`${path}/submit`);
  expect(submit.status).toBe(200);
  expect(ResearchEthicsApprovalSchema.parse(await submit.json()).status).toBe("submitted");

  const decision = `${path}/decision`;
  expect((await post(decision, approval)).status).toBe(403);
  const robert = mockDb.roleProfiles.find((profile) => profile.id === NB_ROBERT)!;
  mockDb.roleProfiles.unshift({ ...robert, id: "another-robert-staff-profile" });
  expect((await post(decision, approval)).status).toBe(403);

  grantEthicsDecideToTeacher();
  const asMarcus = { userId: USER.nbMarcus };
  await expectField(
    await post(decision, { ...approval, decision: "approved_with_conditions" }, asMarcus),
    "conditions",
  );
  const conditions = "PrivateEthicsCondition-42";
  await expectField(
    await post(decision, { ...approval, conditions }, asMarcus),
    "conditions",
    conditions,
  );

  const options = { ...asMarcus, key: "idemp-eth-1" };
  const approved = await post(decision, approval, options);
  expect(approved.status).toBe(200);
  const decided = ResearchEthicsApprovalSchema.parse(await approved.json());
  expect(decided).toMatchObject({
    status: "approved",
    decidedByStaffProfileId: NB_MARCUS,
    validFrom: approval.validFrom,
    validUntil: approval.validUntil,
  });

  const replay = await post(decision, approval, options);
  expect(replay.status).toBe(200);
  expect(await replay.json()).toEqual(decided);
  expect((await post(decision, rejection, asMarcus)).status).toBe(409);
});

it("enforces permissions, staff profile, key, cross-tenant 404 and M71 plan", async () => {
  const asElena = { userId: USER.nbElena };
  const forbidden = await Promise.all([
    post("/research-projects", projectPayload, asElena),
    post(`/research-projects/${PROJECT.nbProposed}/status`, withdrawn, asElena),
    post("/research-grants", grantPayload(), asElena),
    post(`/research-grants/${GRANT.nbSubmitted}/submit`, submission, asElena),
    post(`/research-grants/${GRANT.nbSubmitted}/outcome`, decline, asElena),
    post(`/research-ethics-approvals/${ETHICS.nbDraft}/submit`, undefined, asElena),
    post(`/research-ethics-approvals/${ETHICS.nbDraft}/decision`, rejection, asElena),
  ]);
  for (const response of forbidden) expect(response.status).toBe(403);

  const crossTenant = await Promise.all([
    post(`/research-projects/${PROJECT.axActive}/status`, withdrawn),
    post("/research-grants", grantPayload({ projectId: PROJECT.axActive })),
    post(`/research-grants/${GRANT.axDrafting}/submit`, submission),
    post(`/research-grants/${GRANT.axAwarded}/outcome`, decline),
    post(`/research-ethics-approvals/${ETHICS.axSubmitted}/submit`),
    post(`/research-ethics-approvals/${ETHICS.axSubmitted}/decision`, rejection),
  ]);
  for (const response of crossTenant) expect(response.status).toBe(404);
  expect((await post("/research-projects", projectPayload, { key: null })).status).toBe(400);

  grantEthicsDecideToTeacher();
  mockDb.roleProfiles = mockDb.roleProfiles.filter((profile) => profile.id !== NB_MARCUS);
  const noStaffProfile = await post(
    `/research-ethics-approvals/${ETHICS.nbDraft}/decision`,
    rejection,
    {
      userId: USER.nbMarcus,
    },
  );
  expect(noStaffProfile.status).toBe(403);

  mockDb.entitlements = mockDb.entitlements.filter(
    (e) => !(e.tenantId === nb && e.moduleId === "M71"),
  );
  const disabled = await post("/research-projects", projectPayload);
  expect(disabled.status).toBe(403);
  expect(await disabled.json()).toMatchObject({ error: { code: "module_disabled" } });
});
