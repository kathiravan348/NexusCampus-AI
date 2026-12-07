import {
  AidApplicationSchema,
  AidAwardSchema,
  AidDisbursementSchema,
  AidEligibilityMatchSchema,
  AidMeansTestSchema,
  AidProgrammeSchema,
  AidRenewalCheckSchema,
  AidSponsorReportSchema,
  AidSponsorSchema,
  pageSchema,
} from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import {
  AID_APPLICATION as APP,
  AID_AWARD as AWD,
  AID_PROGRAMME as PRG,
  AID_SPONSOR as SPN,
  TENANT,
  USER,
} from "../fixtures";
import { server } from "../node";
import type { Parser } from "./route";

const { littleSteps: ls, riverside: rv, northbridge: nb, apex: ax, harmony: hm } = TENANT;

const SponsorPage = pageSchema(AidSponsorSchema);
const ProgrammePage = pageSchema(AidProgrammeSchema);
const ApplicationPage = pageSchema(AidApplicationSchema);
const MeansTestPage = pageSchema(AidMeansTestSchema);
const AwardPage = pageSchema(AidAwardSchema);
const RenewalCheckPage = pageSchema(AidRenewalCheckSchema);
const DisbursementPage = pageSchema(AidDisbursementSchema);
const SponsorReportPage = pageSchema(AidSponsorReportSchema);
const EligibilityMatchPage = pageSchema(AidEligibilityMatchSchema);

const MANAGE_ONLY_ROUTES = [
  "/aid-means-tests",
  "/aid-awards",
  "/aid-renewal-checks",
  "/aid-disbursements",
  "/aid-sponsor-reports",
  "/aid-eligibility-matches",
] as const;

const ALL_ROUTES = [
  "/aid-sponsors",
  "/aid-programmes",
  "/aid-applications",
  `/aid-applications/${APP.rvApprovedSuspended}`,
  ...MANAGE_ONLY_ROUTES,
] as const;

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

describe("M87 read handlers", () => {
  it("lists every M87 endpoint in each entitled demo tenant", async () => {
    const tenants: readonly [
      tenantId: string,
      userId: string,
      counts: readonly [
        sponsors: number,
        programmes: number,
        applications: number,
        meansTests: number,
        awards: number,
        renewals: number,
        disbursements: number,
        reports: number,
        matches: number,
      ],
    ][] = [
      [rv, USER.rvHelen, [1, 2, 3, 1, 2, 1, 1, 1, 1]],
      [nb, USER.nbRobert, [1, 2, 3, 1, 2, 1, 1, 1, 1]],
      [ax, USER.axKarthik, [1, 1, 2, 1, 1, 1, 1, 1, 1]],
    ];

    for (const [tenantId, userId, counts] of tenants) {
      const [spnN, prgN, appN, mtN, awdN, renN, dsbN, repN, matN] = counts;
      const lists: readonly [string, Parser<{ total: number }>, number][] = [
        ["/aid-sponsors", SponsorPage, spnN],
        ["/aid-programmes", ProgrammePage, prgN],
        ["/aid-applications", ApplicationPage, appN],
        ["/aid-means-tests", MeansTestPage, mtN],
        ["/aid-awards", AwardPage, awdN],
        ["/aid-renewal-checks", RenewalCheckPage, renN],
        ["/aid-disbursements", DisbursementPage, dsbN],
        ["/aid-sponsor-reports", SponsorReportPage, repN],
      ];
      for (const [route, schema, expected] of lists) {
        expect((await parse(await get(route, userId, tenantId), schema)).total).toBe(expected);
      }

      const matches = await parse(
        await get("/aid-eligibility-matches", userId, tenantId),
        EligibilityMatchPage,
      );
      expect(matches.total).toBe(matN);
      expect(matches.items.every((item) => item.aiGenerated)).toBe(true);
    }
  });

  it("serves application detail and narrows every manage list filter", async () => {
    const app = await parse(
      await get(`/aid-applications/${APP.rvApprovedOffered}`),
      AidApplicationSchema,
    );
    expect(app.id).toBe(APP.rvApprovedOffered);

    const mtMia = await parse(
      await get(`/aid-means-tests?applicationId=${APP.rvApprovedOffered}`),
      MeansTestPage,
    );
    const mtOliver = await parse(
      await get(`/aid-means-tests?applicationId=${APP.rvApprovedSuspended}`),
      MeansTestPage,
    );
    expect(mtMia.items).toHaveLength(1);
    expect(mtMia.items[0]?.applicationId).toBe(APP.rvApprovedOffered);
    expect(mtOliver.items).toHaveLength(0);

    const sportsAwards = await parse(
      await get(`/aid-awards?programmeId=${PRG.rvSports}`),
      AwardPage,
    );
    const needAwards = await parse(await get(`/aid-awards?programmeId=${PRG.rvNeed}`), AwardPage);
    expect(sportsAwards.items).toHaveLength(1);
    expect(sportsAwards.items[0]?.id).toBe(AWD.rvSuspended);
    expect(needAwards.items).toHaveLength(1);
    expect(needAwards.items[0]?.id).toBe(AWD.rvOffered);

    const renSuspended = await parse(
      await get(`/aid-renewal-checks?awardId=${AWD.rvSuspended}`),
      RenewalCheckPage,
    );
    const renOffered = await parse(
      await get(`/aid-renewal-checks?awardId=${AWD.rvOffered}`),
      RenewalCheckPage,
    );
    expect(renSuspended.items).toHaveLength(1);
    expect(renOffered.items).toHaveLength(0);

    const dsbSuspended = await parse(
      await get(`/aid-disbursements?awardId=${AWD.rvSuspended}`),
      DisbursementPage,
    );
    const dsbOffered = await parse(
      await get(`/aid-disbursements?awardId=${AWD.rvOffered}`),
      DisbursementPage,
    );
    expect(dsbSuspended.items).toHaveLength(1);
    expect(dsbOffered.items).toHaveLength(0);

    const reports = await parse(
      await get(`/aid-sponsor-reports?sponsorId=${SPN.rvGov}`),
      SponsorReportPage,
    );
    expect(reports.items).toHaveLength(1);
    expect(reports.items[0]?.sponsorId).toBe(SPN.rvGov);

    const matLeo = await parse(
      await get(`/aid-eligibility-matches?applicationId=${APP.rvSubmitted}`),
      EligibilityMatchPage,
    );
    const matMia = await parse(
      await get(`/aid-eligibility-matches?applicationId=${APP.rvApprovedOffered}`),
      EligibilityMatchPage,
    );
    expect(matLeo.items).toHaveLength(1);
    expect(matLeo.items[0]?.aiGenerated).toBe(true);
    expect(matMia.items).toHaveLength(0);
  });

  it("returns 404 without leaking fields for cross-tenant or unknown ids", async () => {
    const missingRoutes = [
      `/aid-applications/${APP.nbApprovedAccepted}`,
      "/aid-applications/aid-app-does-not-exist",
      `/aid-means-tests?applicationId=${APP.nbApprovedDeclined}`,
      "/aid-means-tests?applicationId=aid-app-does-not-exist",
      `/aid-awards?programmeId=${PRG.nbMerit}`,
      "/aid-awards?programmeId=aid-prg-does-not-exist",
      `/aid-renewal-checks?awardId=${AWD.nbAccepted}`,
      "/aid-renewal-checks?awardId=aid-awd-does-not-exist",
      `/aid-disbursements?awardId=${AWD.nbAccepted}`,
      "/aid-disbursements?awardId=aid-awd-does-not-exist",
      `/aid-sponsor-reports?sponsorId=${SPN.nbDonor}`,
      "/aid-sponsor-reports?sponsorId=aid-spn-does-not-exist",
      `/aid-eligibility-matches?applicationId=${APP.nbUnderReview}`,
      "/aid-eligibility-matches?applicationId=aid-app-does-not-exist",
    ];
    for (const route of missingRoutes) {
      const res = await get(route);
      expect(res.status).toBe(404);
      const body = await res.json();
      expect(body).toMatchObject({ error: { code: "not_found" } });
      expect(JSON.stringify(body)).not.toMatch(
        /Jordan|Sofia|Aiden|Northbridge|computer science|6500000|merit/i,
      );
    }
  });

  it("scopes guardian and learner to programmes and own applications", async () => {
    // Guardian Grace is linked to Oliver and Mia, not Leo.
    expect((await parse(await get("/aid-programmes", USER.rvGrace), ProgrammePage)).total).toBe(2);
    const graceApps = await parse(await get("/aid-applications", USER.rvGrace), ApplicationPage);
    expect(graceApps.items.map((row) => row.id)).toEqual([
      APP.rvApprovedSuspended,
      APP.rvApprovedOffered,
    ]);
    const graceOwn = await parse(
      await get(`/aid-applications/${APP.rvApprovedOffered}`, USER.rvGrace),
      AidApplicationSchema,
    );
    expect(graceOwn.id).toBe(APP.rvApprovedOffered);

    const graceOther = await get(`/aid-applications/${APP.rvSubmitted}`, USER.rvGrace);
    expect(graceOther.status).toBe(404);
    const graceOtherBody = await graceOther.json();
    expect(graceOtherBody).toMatchObject({ error: { code: "not_found" } });
    expect(JSON.stringify(graceOtherBody)).not.toMatch(/Leo|athletics|bursary/i);

    // Learner Oliver sees only his own application, not Mia's or Leo's.
    expect((await parse(await get("/aid-programmes", USER.rvOliver), ProgrammePage)).total).toBe(2);
    const oliverApps = await parse(await get("/aid-applications", USER.rvOliver), ApplicationPage);
    expect(oliverApps.items.map((row) => row.id)).toEqual([APP.rvApprovedSuspended]);
    const oliverOwn = await parse(
      await get(`/aid-applications/${APP.rvApprovedSuspended}`, USER.rvOliver),
      AidApplicationSchema,
    );
    expect(oliverOwn.id).toBe(APP.rvApprovedSuspended);

    for (const otherId of [APP.rvApprovedOffered, APP.rvSubmitted]) {
      const res = await get(`/aid-applications/${otherId}`, USER.rvOliver);
      expect(res.status).toBe(404);
      const body = await res.json();
      expect(body).toMatchObject({ error: { code: "not_found" } });
      expect(JSON.stringify(body)).not.toMatch(/Mia|Leo|family assistance|athletics/i);
    }

    for (const userId of [USER.rvGrace, USER.rvOliver]) {
      for (const route of ["/aid-sponsors", ...MANAGE_ONLY_ROUTES]) {
        const res = await get(route, userId);
        expect(res.status).toBe(403);
        expect(await res.json()).toMatchObject({ error: { code: "forbidden" } });
      }
    }
  });

  it("denies a teacher everywhere and enforces M87 entitlement", async () => {
    for (const route of ALL_ROUTES) {
      const res = await get(route, USER.rvTom);
      expect(res.status).toBe(403);
      expect(await res.json()).toMatchObject({ error: { code: "forbidden" } });
    }

    // Demo tenants without M87 on their plan get 403 module_disabled.
    for (const [tenantId, userId] of [
      [ls, USER.lsPriya],
      [hm, USER.hmWeiLing],
    ] as const) {
      const res = await get("/aid-programmes", userId, tenantId);
      expect(res.status).toBe(403);
      expect(await res.json()).toMatchObject({ error: { code: "module_disabled" } });
    }

    // Removing M87 entitlement from Riverside denies every endpoint (reset in afterEach).
    mockDb.entitlements = mockDb.entitlements.filter(
      (row) => !(row.tenantId === rv && row.moduleId === "M87"),
    );
    for (const route of ALL_ROUTES) {
      const res = await get(route);
      expect(res.status).toBe(403);
      expect(await res.json()).toMatchObject({ error: { code: "module_disabled" } });
    }
  });
});
