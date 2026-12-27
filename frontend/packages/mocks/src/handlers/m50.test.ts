import {
  AppraisalAiSuggestionSchema,
  AppraisalCycleSchema,
  AppraisalReviewSchema,
  PdCourseSchema,
  StaffCertificationSchema,
  StaffGoalSchema,
  StaffObservationSchema,
  pageSchema,
} from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import { APPRAISAL_IDS, PERSON, ROLE_PROFILES, STAFF_EMPLOYMENT, TENANT, USER } from "../fixtures";
import { server } from "../node";
import type { Parser } from "./route";

const { littleSteps: ls, riverside: rv, northbridge: nb, apex: ax, harmony: hm } = TENANT;

function staffProfileIdOf(personId: string): string {
  const row = ROLE_PROFILES.find((p) => p.personId === personId && p.kind === "staff");
  if (!row) throw new Error(`Missing staff profile for ${personId}`);
  return row.id;
}

const rvTomProfile = staffProfileIdOf(PERSON.rvTom);
const rvAmiraProfile = staffProfileIdOf(PERSON.rvAmira);
const nbElenaProfile = staffProfileIdOf(PERSON.nbElena);

const ALL_ROUTES = [
  "/appraisal-cycles",
  "/staff-goals",
  "/staff-observations",
  `/staff-observations/${APPRAISAL_IDS[rv].observation}`,
  "/appraisal-reviews",
  `/appraisal-reviews/${APPRAISAL_IDS[rv].review}`,
  "/staff-certifications",
  "/pd-courses",
  "/appraisal-ai-suggestions",
] as const;

const CyclePage = pageSchema(AppraisalCycleSchema);
const GoalPage = pageSchema(StaffGoalSchema);
const ObsPage = pageSchema(StaffObservationSchema);
const ReviewPage = pageSchema(AppraisalReviewSchema);
const PdPage = pageSchema(PdCourseSchema);
const CertPage = pageSchema(StaffCertificationSchema);
const AiPage = pageSchema(AppraisalAiSuggestionSchema);

function get(path: string, userId: string = USER.rvHelen, tenantId: string = rv) {
  return fetch(`http://localhost/api/v1${path}`, {
    headers: { [MOCK_HEADER.tenant]: tenantId, [MOCK_HEADER.user]: userId },
  });
}

async function parse<T>(response: Response, schema: Parser<T>): Promise<T> {
  expect(response.status).toBe(200);
  return schema.parse(await response.json());
}

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  server.resetHandlers();
  resetMockDb();
});
afterAll(() => server.close());

describe("M50 read handlers", () => {
  it("serves all M50 endpoints and filters to admin with contract-valid rows", async () => {
    const ofRv = <T extends { tenantId: string }>(rows: readonly T[]) =>
      rows.filter((r) => r.tenantId === rv);

    const cases: readonly [string, Parser<{ items: unknown[] }>, readonly unknown[]][] = [
      ["/appraisal-cycles", CyclePage, ofRv(mockDb.appraisalCycles)],
      ["/staff-goals", GoalPage, ofRv(mockDb.staffGoals)],
      [
        `/staff-goals?staffEmploymentId=${STAFF_EMPLOYMENT.rvTom}`,
        GoalPage,
        ofRv(mockDb.staffGoals).filter((r) => r.staffEmploymentId === STAFF_EMPLOYMENT.rvTom),
      ],
      ["/staff-observations", ObsPage, ofRv(mockDb.staffObservations)],
      [
        `/appraisal-reviews?appraisalCycleId=${APPRAISAL_IDS[rv].cycle}&staffEmploymentId=${STAFF_EMPLOYMENT.rvTom}`,
        ReviewPage,
        ofRv(mockDb.appraisalReviews),
      ],
      ["/pd-courses", PdPage, ofRv(mockDb.pdCourses)],
      [
        `/staff-certifications?staffProfileId=${rvTomProfile}`,
        CertPage,
        ofRv(mockDb.staffCertifications),
      ],
      [
        `/appraisal-ai-suggestions?observationId=${APPRAISAL_IDS[rv].observation}`,
        AiPage,
        ofRv(mockDb.appraisalAiSuggestions),
      ],
    ];

    for (const [route, schema, expected] of cases) {
      const { items } = await parse(await get(route), schema);
      // Lists come newest first; the rows themselves stand in the order they were written.
      expect(items).toHaveLength(expected.length);
      expect(items).toEqual(expect.arrayContaining([...expected]));
    }

    const obs = await parse(
      await get(`/staff-observations/${APPRAISAL_IDS[rv].observation}`),
      StaffObservationSchema,
    );
    const review = await parse(
      await get(`/appraisal-reviews/${APPRAISAL_IDS[rv].review}`),
      AppraisalReviewSchema,
    );
    expect([obs.id, review.id]).toEqual([APPRAISAL_IDS[rv].observation, APPRAISAL_IDS[rv].review]);

    const nbAi = await parse(
      await get(
        `/appraisal-ai-suggestions?appraisalReviewId=${APPRAISAL_IDS[nb].review}`,
        USER.nbRobert,
        nb,
      ),
      AiPage,
    );
    expect(nbAi.items).toHaveLength(1);
    expect(nbAi.items[0]?.aiGenerated).toBe(true);
  });

  it("lists every M50 endpoint across all 5 demo tenants with aiGenerated: true", async () => {
    const admins: readonly [string, string, number][] = [
      [ls, USER.lsPriya, 1],
      [rv, USER.rvHelen, 2],
      [nb, USER.nbRobert, 2],
      [ax, USER.axKarthik, 1],
      [hm, USER.hmWeiLing, 1],
    ];
    for (const [tenantId, userId, expectedGoals] of admins) {
      const lists: readonly [string, Parser<{ total: number }>, number][] = [
        ["/appraisal-cycles", CyclePage, 1],
        ["/staff-goals", GoalPage, expectedGoals],
        ["/staff-observations", ObsPage, 1],
        ["/appraisal-reviews", ReviewPage, 1],
        ["/pd-courses", PdPage, 1],
        ["/staff-certifications", CertPage, 1],
      ];
      for (const [route, schema, expected] of lists) {
        expect((await parse(await get(route, userId, tenantId), schema)).total).toBe(expected);
      }
      const ai = await parse(await get("/appraisal-ai-suggestions", userId, tenantId), AiPage);
      expect(ai.total).toBe(1);
      expect(ai.items.every((item) => item.aiGenerated)).toBe(true);
    }
  });

  it("returns 404 without leaking names or comments for cross-tenant ids and filters", async () => {
    const crossTenantRoutes = [
      `/staff-goals?staffEmploymentId=${STAFF_EMPLOYMENT.nbElena}`,
      `/staff-observations/${APPRAISAL_IDS[nb].observation}`,
      `/appraisal-reviews?appraisalCycleId=${APPRAISAL_IDS[nb].cycle}`,
      `/appraisal-reviews?staffEmploymentId=${STAFF_EMPLOYMENT.nbElena}`,
      `/appraisal-reviews/${APPRAISAL_IDS[nb].review}`,
      `/staff-certifications?staffProfileId=${nbElenaProfile}`,
      `/appraisal-ai-suggestions?observationId=${APPRAISAL_IDS[nb].observation}`,
      `/appraisal-ai-suggestions?appraisalReviewId=${APPRAISAL_IDS[nb].review}`,
    ];
    for (const route of crossTenantRoutes) {
      const res = await get(route);
      expect(res.status).toBe(404);
      const body = await res.json();
      expect(body).toMatchObject({ error: { code: "not_found" } });
      expect(JSON.stringify(body)).not.toMatch(/Elena|Robert|Worked examples|Strong course/i);
    }
  });

  it("scopes teachers to own records, hides others' drafts, and 404s outside scope", async () => {
    expect((await parse(await get("/appraisal-cycles", USER.rvTom), CyclePage)).total).toBe(1);
    expect((await parse(await get("/pd-courses", USER.rvTom), PdPage)).total).toBe(1);

    const tomGoals = await parse(await get("/staff-goals", USER.rvTom), GoalPage);
    expect(tomGoals.items).toHaveLength(1);
    expect(tomGoals.items[0]?.staffEmploymentId).toBe(STAFF_EMPLOYMENT.rvTom);

    const tomObs = await parse(
      await get(`/staff-observations/${APPRAISAL_IDS[rv].observation}`, USER.rvTom),
      StaffObservationSchema,
    );
    const tomReview = await parse(
      await get(`/appraisal-reviews/${APPRAISAL_IDS[rv].review}`, USER.rvTom),
      AppraisalReviewSchema,
    );
    expect([tomObs.id, tomReview.id]).toEqual([
      APPRAISAL_IDS[rv].observation,
      APPRAISAL_IDS[rv].review,
    ]);
    const tomOwnLists: readonly [string, Parser<{ items: unknown[] }>][] = [
      ["/staff-observations", ObsPage],
      [`/appraisal-reviews?staffEmploymentId=${STAFF_EMPLOYMENT.rvTom}`, ReviewPage],
      [`/staff-certifications?staffProfileId=${rvTomProfile}`, CertPage],
    ];
    for (const [route, schema] of tomOwnLists) {
      expect((await parse(await get(route, USER.rvTom), schema)).items).toHaveLength(1);
    }

    const amiraGoals = await parse(await get("/staff-goals", USER.rvAmira), GoalPage);
    expect(amiraGoals.items).toHaveLength(1);
    expect(amiraGoals.items[0]?.staffEmploymentId).toBe(STAFF_EMPLOYMENT.rvAmira);
    const amiraEmptyLists: readonly [string, Parser<{ items: unknown[] }>][] = [
      ["/staff-observations", ObsPage],
      ["/appraisal-reviews", ReviewPage],
      ["/staff-certifications", CertPage],
    ];
    for (const [route, schema] of amiraEmptyLists) {
      expect((await parse(await get(route, USER.rvAmira), schema)).items).toEqual([]);
    }

    const outOfScope = [
      `/staff-goals?staffEmploymentId=${STAFF_EMPLOYMENT.rvTom}`,
      `/staff-observations/${APPRAISAL_IDS[rv].observation}`,
      `/appraisal-reviews?staffEmploymentId=${STAFF_EMPLOYMENT.rvTom}`,
      `/appraisal-reviews/${APPRAISAL_IDS[rv].review}`,
      `/staff-certifications?staffProfileId=${rvTomProfile}`,
    ];
    for (const route of outOfScope) {
      const res = await get(route, USER.rvAmira);
      expect(res.status).toBe(404);
      const body = await res.json();
      expect(body).toMatchObject({ error: { code: "not_found" } });
      expect(JSON.stringify(body)).not.toMatch(/Tom|Helen|safety|formative/i);
    }

    // Observed teacher never sees another person's draft observation (Little Steps fixture).
    const lsObs = await parse(await get("/staff-observations", USER.lsArjun, ls), ObsPage);
    expect(lsObs.items).toEqual([]);
    const lsDraft = await get(
      `/staff-observations/${APPRAISAL_IDS[ls].observation}`,
      USER.lsArjun,
      ls,
    );
    expect(lsDraft.status).toBe(404);

    // Observer teacher sees a draft they wrote, while the observed teacher gets 404.
    const base = mockDb.staffObservations[0];
    if (!base) throw new Error("Missing observation fixture");
    const peerDraft = {
      ...base,
      id: "staff-obs-rv-peer-draft",
      tenantId: rv,
      observerStaffProfileId: rvAmiraProfile,
      observedStaffProfileId: rvTomProfile,
      status: "draft" as const,
      sharedAt: null,
      acknowledgedAt: null,
    };
    mockDb.staffObservations.push(peerDraft);

    const amiraObs = await parse(await get("/staff-observations", USER.rvAmira), ObsPage);
    expect(amiraObs.items.map((o) => o.id)).toEqual([peerDraft.id]);
    const amiraDetail = await parse(
      await get(`/staff-observations/${peerDraft.id}`, USER.rvAmira),
      StaffObservationSchema,
    );
    expect(amiraDetail.id).toBe(peerDraft.id);
    expect((await get(`/staff-observations/${peerDraft.id}`, USER.rvTom)).status).toBe(404);
  });

  it("denies teacher on AI suggestions and guardian/learner on every endpoint", async () => {
    const teacherAi = await get("/appraisal-ai-suggestions", USER.rvTom);
    expect(teacherAi.status).toBe(403);
    expect(await teacherAi.json()).toMatchObject({ error: { code: "forbidden" } });

    for (const userId of [USER.rvGrace, USER.rvOliver]) {
      for (const route of ALL_ROUTES) {
        const res = await get(route, userId);
        expect(res.status).toBe(403);
        expect(await res.json()).toMatchObject({ error: { code: "forbidden" } });
      }
    }
  });

  it("enforces separate appraisal.read / pd.read grants and M50 entitlement", async () => {
    for (const role of mockDb.roles.filter((r) => r.tenantId === rv)) {
      role.permissions = role.permissions.filter((p) => p !== "m50.pd.read");
    }
    expect((await get("/pd-courses")).status).toBe(403);
    expect((await get("/appraisal-cycles")).status).toBe(200);

    resetMockDb();
    mockDb.entitlements = mockDb.entitlements.filter(
      (row) => !(row.tenantId === rv && row.moduleId === "M50"),
    );
    for (const route of ALL_ROUTES) {
      const res = await get(route);
      expect(res.status).toBe(403);
      expect(await res.json()).toMatchObject({ error: { code: "module_disabled" } });
    }
  });
});
