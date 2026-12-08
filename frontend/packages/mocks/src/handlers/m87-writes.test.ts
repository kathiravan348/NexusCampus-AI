import { AidApplicationSchema, AidEligibilityMatchSchema } from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import {
  AID_APPLICATION as APP,
  AID_ELIGIBILITY_MATCH as MATCH,
  AID_PROGRAMME as PRG,
  CALENDAR,
  LEARNER,
  PERSON,
  ROLE_PROFILES,
  TENANT,
  USER,
} from "../fixtures";
import { server } from "../node";

const { riverside: rv, northbridge: nb } = TENANT;
const BASE = "http://localhost/api/v1";
const staffId = (tenantId: string, personId: string) =>
  ROLE_PROFILES.find(
    (p) => p.tenantId === tenantId && p.personId === personId && p.kind === "staff",
  )!.id;

let seq = 0;
const nextKey = () => `k-m87-${++seq}`;
const asGrace = { userId: USER.rvGrace };
const asOliver = { userId: USER.rvOliver };
const approve = { decision: "approved", note: null };
const accept = { decision: "accepted" };

function post(
  path: string,
  body?: unknown,
  opts: { userId?: string; tenantId?: string; key?: string | null } = {},
) {
  const { userId = USER.rvHelen, tenantId = rv, key = nextKey() } = opts;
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

function keepOpen(programmeId: string) {
  const prog = mockDb.aidProgrammes.find((p) => p.id === programmeId);
  if (prog) Object.assign(prog, { opensOn: "2020-01-01", closesOn: "2099-12-31", active: true });
}

const applyPayload = (overrides: Record<string, unknown> = {}) => ({
  clientId: "11111111-1111-4111-8111-111111111111",
  programmeId: PRG.rvNeed,
  learnerId: LEARNER.rvOliver,
  academicYearId: CALENDAR.riversideSchool,
  statement: "Requesting family assistance for spring term.",
  documentFileIds: ["fil-doc-1"],
  ...overrides,
});

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  server.resetHandlers();
  resetMockDb();
});
afterAll(() => server.close());

describe("M87 write handlers", () => {
  it("applies with clientId dedupe, submits, withdraws and blocks duplicates", async () => {
    keepOpen(PRG.rvNeed);
    const before = mockDb.aidApplications.length;
    const body = applyPayload();
    const res1 = await post("/aid-applications", body, asGrace);
    expect(res1.status).toBe(201);
    const draft = AidApplicationSchema.parse(await res1.json());
    expect(draft).toMatchObject({
      status: "draft",
      learnerId: LEARNER.rvOliver,
      programmeId: PRG.rvNeed,
      submittedAt: null,
    });
    expect(mockDb.aidApplications).toHaveLength(before + 1);

    const res2 = await post("/aid-applications", body, asGrace);
    expect(res2.status).toBe(200);
    expect(AidApplicationSchema.parse(await res2.json()).id).toBe(draft.id);
    expect(mockDb.aidApplications).toHaveLength(before + 1);

    const dup = await post(
      "/aid-applications",
      applyPayload({ clientId: "22222222-2222-4222-8222-222222222222" }),
      asGrace,
    );
    expect(dup.status).toBe(409);

    const sub = await post(`/aid-applications/${draft.id}/submit`, undefined, {
      ...asGrace,
      key: "idemp-submit-1",
    });
    expect(sub.status).toBe(200);
    const submitted = AidApplicationSchema.parse(await sub.json());
    expect(submitted.status).toBe("submitted");
    expect(submitted.submittedAt).not.toBeNull();

    const replay = await post(`/aid-applications/${draft.id}/submit`, undefined, {
      ...asGrace,
      key: "idemp-submit-1",
    });
    expect(replay.status).toBe(200);
    expect((await replay.json()).submittedAt).toBe(submitted.submittedAt);
    const sub2 = await post(`/aid-applications/${draft.id}/submit`, undefined, asGrace);
    expect(sub2.status).toBe(409);

    const wd = await post(`/aid-applications/${draft.id}/withdraw`, undefined, asOliver);
    expect(wd.status).toBe(200);
    expect(AidApplicationSchema.parse(await wd.json()).status).toBe("withdrawn");
    const wd2 = await post(`/aid-applications/${draft.id}/withdraw`, undefined, asOliver);
    const wdApproved = await post(
      `/aid-applications/${APP.rvApprovedOffered}/withdraw`,
      undefined,
      asGrace,
    );
    expect([wd2.status, wdApproved.status]).toEqual([409, 409]);

    const freshRes = await post(
      "/aid-applications",
      applyPayload({ clientId: "33333333-3333-4333-8333-333333333333" }),
      asOliver,
    );
    expect(freshRes.status).toBe(201);
    const fresh = AidApplicationSchema.parse(await freshRes.json());
    const wdDraft = await post(`/aid-applications/${fresh.id}/withdraw`, undefined, asOliver);
    expect(wdDraft.status).toBe(200);
    expect(AidApplicationSchema.parse(await wdDraft.json()).status).toBe("withdrawn");
  });

  it("validates learner scope, programme, year, own 404 and never echoes text", async () => {
    keepOpen(PRG.rvNeed);
    const secret = "SensitiveAidStatement99";
    const otherLearner = await post(
      "/aid-applications",
      applyPayload({ learnerId: LEARNER.rvLeo, statement: secret }),
      asGrace,
    );
    expect(otherLearner.status).toBe(422);
    const otherJson = await otherLearner.json();
    expect(otherJson.error.details).toEqual([{ path: "learnerId", message: "Invalid aid field" }]);
    expect(JSON.stringify(otherJson)).not.toContain(secret);

    const prog = mockDb.aidProgrammes.find((p) => p.id === PRG.rvNeed)!;
    prog.closesOn = "2020-01-01";
    const closed = await post("/aid-applications", applyPayload(), asGrace);
    expect(closed.status).toBe(422);
    expect((await closed.json()).error.details[0]?.path).toBe("programmeId");

    keepOpen(PRG.rvNeed);
    prog.active = false;
    const inactive = await post("/aid-applications", applyPayload(), asGrace);
    expect(inactive.status).toBe(422);
    expect((await inactive.json()).error.details[0]?.path).toBe("programmeId");

    keepOpen(PRG.rvNeed);
    const badYear = await post(
      "/aid-applications",
      applyPayload({ academicYearId: CALENDAR.northbridge }),
      asGrace,
    );
    expect(badYear.status).toBe(422);
    expect((await badYear.json()).error.details[0]?.path).toBe("academicYearId");

    const tooLong = await post(
      "/aid-applications",
      applyPayload({ statement: `${secret}${"x".repeat(4000)}` }),
      asGrace,
    );
    expect(tooLong.status).toBe(422);
    expect(await tooLong.text()).not.toContain(secret);

    expect(
      (await post(`/aid-applications/${APP.rvSubmitted}/submit`, undefined, asGrace)).status,
    ).toBe(404);
    expect(
      (await post(`/aid-applications/${APP.rvSubmitted}/withdraw`, undefined, asGrace)).status,
    ).toBe(404);
  });

  it("reviews, decides applications with note rules, and decides AI matches", async () => {
    keepOpen(PRG.rvNeed);
    const awardsBefore = mockDb.aidAwards.length;
    const draft = AidApplicationSchema.parse(
      await (await post("/aid-applications", applyPayload(), asGrace)).json(),
    );

    expect((await post(`/aid-applications/${draft.id}/review`)).status).toBe(409);
    const secretNote = "PrivateDecisionNote99";
    const decideDraft = await post(`/aid-applications/${draft.id}/decision`, {
      decision: "approved",
      note: secretNote,
    });
    expect(decideDraft.status).toBe(409);
    expect(await decideDraft.text()).not.toContain(secretNote);

    const rev = await post(`/aid-applications/${APP.rvSubmitted}/review`);
    expect(rev.status).toBe(200);
    expect(AidApplicationSchema.parse(await rev.json()).status).toBe("under_review");

    const noNote = await post(`/aid-applications/${APP.rvSubmitted}/decision`, {
      decision: "rejected",
      note: null,
    });
    expect(noNote.status).toBe(422);
    expect((await noNote.json()).error.details).toEqual([
      { path: "note", message: "Invalid aid field" },
    ]);

    const overNote = await post(`/aid-applications/${APP.rvSubmitted}/decision`, {
      decision: "rejected",
      note: `${secretNote}${"n".repeat(500)}`,
    });
    expect(overNote.status).toBe(422);
    expect(await overNote.text()).not.toContain(secretNote);

    const rej = await post(`/aid-applications/${APP.rvSubmitted}/decision`, {
      decision: "rejected",
      note: "Insufficient supporting documentation.",
    });
    expect(rej.status).toBe(200);
    const rejected = AidApplicationSchema.parse(await rej.json());
    expect(rejected).toMatchObject({
      status: "rejected",
      decidedByStaffProfileId: staffId(rv, PERSON.rvHelen),
      decisionNote: "Insufficient supporting documentation.",
    });
    expect(rejected.decidedAt).not.toBeNull();
    expect(mockDb.aidAwards).toHaveLength(awardsBefore);

    const appBefore = structuredClone(mockDb.aidApplications.find((a) => a.id === APP.rvSubmitted));
    const matchPath = `/aid-eligibility-matches/${MATCH.rvPending}/decision`;
    const m1 = await post(matchPath, { decision: "accepted" }, { key: "idemp-match-1" });
    expect(m1.status).toBe(200);
    const decidedMatch = AidEligibilityMatchSchema.parse(await m1.json());
    expect(decidedMatch).toMatchObject({
      decision: "accepted",
      decidedByStaffProfileId: staffId(rv, PERSON.rvHelen),
    });
    expect(decidedMatch.decidedAt).not.toBeNull();
    expect(mockDb.aidApplications.find((a) => a.id === APP.rvSubmitted)).toEqual(appBefore);

    const mReplay = await post(matchPath, { decision: "accepted" }, { key: "idemp-match-1" });
    expect(mReplay.status).toBe(200);
    expect((await mReplay.json()).decidedAt).toBe(decidedMatch.decidedAt);
    expect((await post(matchPath, { decision: "rejected" })).status).toBe(409);

    mockDb.roleProfiles = mockDb.roleProfiles.filter(
      (p) => !(p.tenantId === nb && p.personId === PERSON.nbRobert && p.kind === "staff"),
    );
    const nbOpts = { userId: USER.nbRobert, tenantId: nb };
    const noStaff = await Promise.all([
      post(`/aid-applications/${APP.nbUnderReview}/decision`, approve, nbOpts),
      post(`/aid-eligibility-matches/${MATCH.nbPending}/decision`, accept, nbOpts),
    ]);
    for (const res of noStaff) expect(res.status).toBe(403);
  });

  it("enforces permissions, missing key, cross-tenant 404 and M87 entitlement", async () => {
    const asTom = { userId: USER.rvTom };
    const forbidden = await Promise.all([
      post("/aid-applications", applyPayload(), asTom),
      post(`/aid-applications/${APP.rvSubmitted}/review`, undefined, asTom),
      post(`/aid-eligibility-matches/${MATCH.rvPending}/decision`, accept, asTom),
      post(`/aid-applications/${APP.rvSubmitted}/review`, undefined, asGrace),
    ]);
    for (const res of forbidden) expect(res.status).toBe(403);

    const xTenant = await Promise.all([
      post(`/aid-applications/${APP.nbUnderReview}/review`),
      post(`/aid-applications/${APP.nbUnderReview}/decision`, approve),
      post(`/aid-eligibility-matches/${MATCH.nbPending}/decision`, accept),
    ]);
    for (const res of xTenant) expect(res.status).toBe(404);

    const noKey = await post("/aid-applications", applyPayload(), { ...asGrace, key: null });
    expect(noKey.status).toBe(400);

    mockDb.entitlements = mockDb.entitlements.filter(
      (e) => !(e.tenantId === rv && e.moduleId === "M87"),
    );
    const disabled = await post("/aid-applications", applyPayload(), asGrace);
    expect(disabled.status).toBe(403);
    expect(await disabled.json()).toMatchObject({ error: { code: "module_disabled" } });
  });
});
