import {
  GovernanceBodySchema,
  GovernanceMeetingSchema,
  GovernanceMinutesAiSummarySchema,
  GovernanceMinutesSchema,
  GovernanceResolutionSchema,
  PolicyAcknowledgementSchema,
  PolicySchema,
  PolicyVersionSchema,
  pageSchema,
  type Page,
} from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import {
  GOVERNANCE_BODY as B,
  GOVERNANCE_MEETING as M,
  GOVERNANCE_MINUTES_AI_SUMMARY as SUM,
  GOVERNANCE_MINUTES_ID as MIN,
  GOVERNANCE_RESOLUTION as R,
  POLICY as P,
  POLICY_ACKNOWLEDGEMENT as ACK,
  POLICY_VERSION as PV,
  TENANT,
  USER,
} from "../fixtures";
import { server } from "../node";
import type { Parser } from "./route";

const { littleSteps: ls, riverside: rv, northbridge: nb, apex: ax, harmony: hm } = TENANT;

const PG = {
  body: pageSchema(GovernanceBodySchema),
  meeting: pageSchema(GovernanceMeetingSchema),
  res: pageSchema(GovernanceResolutionSchema),
  min: pageSchema(GovernanceMinutesSchema),
  sum: pageSchema(GovernanceMinutesAiSummarySchema),
  pol: pageSchema(PolicySchema),
  ver: pageSchema(PolicyVersionSchema),
  ack: pageSchema(PolicyAcknowledgementSchema),
};

const LIST_ENDPOINTS: readonly [string, Parser<Page<{ id: string }>>][] = [
  ["/governance-bodies", PG.body],
  ["/governance-meetings", PG.meeting],
  ["/governance-resolutions", PG.res],
  ["/governance-minutes", PG.min],
  ["/governance-minutes-ai-summaries", PG.sum],
  ["/policies", PG.pol],
  ["/policy-versions", PG.ver],
  ["/policy-acknowledgements", PG.ack],
];

function get(path: string, userId: string = USER.rvHelen, tenantId: string = rv) {
  return fetch(`http://localhost/api/v1${path}`, {
    headers: { [MOCK_HEADER.tenant]: tenantId, [MOCK_HEADER.user]: userId },
  });
}

async function parse<T>(response: Response, schema: Parser<T>): Promise<T> {
  expect(response.status).toBe(200);
  return schema.parse(await response.json());
}

async function ids<T extends { id: string }>(
  path: string,
  schema: Parser<Page<T>>,
  userId: string = USER.rvHelen,
  tenantId: string = rv,
): Promise<string[]> {
  return (await parse(await get(path, userId, tenantId), schema)).items.map((item) => item.id);
}

async function oneId<T extends { id: string }>(
  path: string,
  schema: Parser<T>,
  userId: string = USER.rvHelen,
  tenantId: string = rv,
): Promise<string> {
  return (await parse(await get(path, userId, tenantId), schema)).id;
}

async function expectNotFound(response: Response, leak: RegExp): Promise<void> {
  expect(response.status).toBe(404);
  const body = await response.json();
  expect(body).toMatchObject({ error: { code: "not_found" } });
  expect(JSON.stringify(body)).not.toMatch(leak);
}

async function expectStatus(response: Response, status: number, code: string): Promise<void> {
  expect(response.status).toBe(status);
  expect(await response.json()).toMatchObject({ error: { code } });
}

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  server.resetHandlers();
  resetMockDb();
});
afterAll(() => server.close());

describe("M90 read handlers", () => {
  it("lists every M90 endpoint in each entitled demo tenant and parses every row", async () => {
    const tenants: readonly [string, string, readonly number[]][] = [
      [rv, USER.rvHelen, [2, 2, 2, 2, 1, 2, 3, 2]],
      [nb, USER.nbRobert, [1, 2, 2, 1, 1, 2, 3, 2]],
    ];

    for (const [tenantId, userId, counts] of tenants) {
      for (const [i, [path, schema]] of LIST_ENDPOINTS.entries()) {
        expect((await ids(path, schema, userId, tenantId)).length).toBe(counts[i]);
      }
      const ai = await parse(
        await get("/governance-minutes-ai-summaries", userId, tenantId),
        PG.sum,
      );
      expect(ai.items.every((item) => item.aiGenerated)).toBe(true);
    }

    for (const [tenantId, userId] of [
      [ls, USER.lsPriya],
      [ax, USER.axKarthik],
      [hm, USER.hmWeiLing],
    ] as const) {
      await expectStatus(await get("/policies", userId, tenantId), 403, "module_disabled");
    }
  });

  it("serves detail routes and narrows every list with its filter", async () => {
    expect(await oneId(`/governance-meetings/${M.rvAutumnHeld}`, GovernanceMeetingSchema)).toBe(
      M.rvAutumnHeld,
    );
    expect(await oneId(`/governance-minutes/${MIN.rvAutumnV1}`, GovernanceMinutesSchema)).toBe(
      MIN.rvAutumnV1,
    );
    expect(await oneId(`/policies/${P.rvSafeguarding}`, PolicySchema)).toBe(P.rvSafeguarding);

    const { rvAutumnHeld: mtg, rvSubScheduled: sub } = M;
    const { rvAutumnV1: min1, rvAutumnV2: min2 } = MIN;
    const { rvSafeV1: v1, rvSafeV2: v2 } = PV;
    const { rvStaffTom: ackTom, rvGuardianGrace: ackGrace } = ACK;
    const filtered: readonly [string, Parser<Page<{ id: string }>>, readonly string[]][] = [
      [`/governance-meetings?bodyId=${B.rvBoard}`, PG.meeting, [mtg]],
      [`/governance-resolutions?meetingId=${mtg}`, PG.res, [R.rvPolicy, R.rvReserve]],
      [`/governance-resolutions?meetingId=${sub}`, PG.res, []],
      [`/governance-minutes?meetingId=${mtg}`, PG.min, [min1, min2]],
      [`/governance-minutes-ai-summaries?minutesId=${min1}`, PG.sum, [SUM.rvAutumn]],
      [`/policy-versions?policyId=${P.rvSafeguarding}`, PG.ver, [v1, v2]],
      [`/policy-acknowledgements?policyVersionId=${v2}`, PG.ack, [ackTom, ackGrace]],
      [`/policy-acknowledgements?policyVersionId=${v1}`, PG.ack, []],
    ];
    for (const [path, schema, expected] of filtered) {
      expect(await ids(path, schema)).toEqual(expected);
    }
  });

  it("returns 404 without leaking data for cross-tenant or unknown ids", async () => {
    const leak =
      /Academic Senate|Fall Semester|Academic Integrity|Faculty Code|Robert|Elena|fil-gov-nb|fil-pol-nb/i;
    const missingPairs: readonly [string, string, string][] = [
      ["/governance-meetings?bodyId=", B.nbSenate, "gov-body-missing"],
      ["/governance-meetings/", M.nbFallHeld, "gov-mtg-missing"],
      ["/governance-resolutions?meetingId=", M.nbFallHeld, "gov-mtg-missing"],
      ["/governance-minutes?meetingId=", M.nbFallHeld, "gov-mtg-missing"],
      ["/governance-minutes/", MIN.nbFallV1, "gov-min-missing"],
      ["/governance-minutes-ai-summaries?minutesId=", MIN.nbFallV1, "gov-min-missing"],
      ["/policies/", P.nbAcademic, "pol-missing"],
      ["/policy-versions?policyId=", P.nbAcademic, "pol-missing"],
      ["/policy-acknowledgements?policyVersionId=", PV.nbAcadV1, "plv-missing"],
    ];
    for (const [prefix, otherId, unknownId] of missingPairs) {
      await expectNotFound(await get(`${prefix}${otherId}`), leak);
      await expectNotFound(await get(`${prefix}${unknownId}`), leak);
    }
  });

  it("hides draft minutes in list and as id from teachers and denies AI summaries", async () => {
    expect(await ids("/governance-minutes", PG.min, USER.rvTom)).toEqual([MIN.rvAutumnV1]);
    expect(
      await oneId(`/governance-minutes/${MIN.rvAutumnV1}`, GovernanceMinutesSchema, USER.rvTom),
    ).toBe(MIN.rvAutumnV1);
    await expectNotFound(
      await get(`/governance-minutes/${MIN.rvAutumnV2}`, USER.rvTom),
      /fil-gov-rv-min-2|Autumn Term|Helen/i,
    );
    const aiUrl = `/governance-minutes-ai-summaries?minutesId=${MIN.rvAutumnV1}`;
    await expectStatus(await get("/governance-minutes-ai-summaries", USER.rvTom), 403, "forbidden");
    await expectStatus(await get(aiUrl, USER.rvTom), 403, "forbidden");

    const nbMin = mockDb.governanceMinutes.find((row) => row.id === MIN.nbFallV1);
    if (nbMin) {
      Object.assign(nbMin, { status: "draft", approvedByStaffProfileId: null, approvedAt: null });
    }

    expect(await ids("/governance-minutes", PG.min, USER.nbElena, nb)).toEqual([]);
    const nbMinUrl = `/governance-minutes?meetingId=${M.nbFallHeld}`;
    expect(await ids(nbMinUrl, PG.min, USER.nbElena, nb)).toEqual([]);
    await expectNotFound(
      await get(`/governance-minutes/${MIN.nbFallV1}`, USER.nbElena, nb),
      /fil-gov-nb-min-1|Fall Semester|Robert/i,
    );
    const nbAi = await get("/governance-minutes-ai-summaries", USER.nbElena, nb);
    await expectStatus(nbAi, 403, "forbidden");
  });

  it("denies guardians and learners on every governance endpoint", async () => {
    const cases = [
      [USER.rvGrace, rv, M.rvAutumnHeld, MIN.rvAutumnV1],
      [USER.rvOliver, rv, M.rvAutumnHeld, MIN.rvAutumnV1],
      [USER.nbPatricia, nb, M.nbFallHeld, MIN.nbFallV1],
      [USER.nbJordan, nb, M.nbFallHeld, MIN.nbFallV1],
    ] as const;

    const govPaths = LIST_ENDPOINTS.slice(0, 5).map(([path]) => path);
    for (const [userId, tenantId, meetingId, minutesId] of cases) {
      const routes = [
        ...govPaths,
        `/governance-meetings/${meetingId}`,
        `/governance-minutes/${minutesId}`,
      ];
      for (const route of routes) {
        await expectStatus(await get(route, userId, tenantId), 403, "forbidden");
      }
    }
  });

  it("hides inactive policies and draft versions and scopes acknowledgements to self", async () => {
    const rvFin = mockDb.policies.find((row) => row.id === P.rvFinance);
    if (rvFin) rvFin.active = false;
    const rvV1 = mockDb.policyVersions.find((row) => row.id === PV.rvSafeV1);
    const draftFields = { status: "draft", approvedByStaffProfileId: null, approvedAt: null };
    if (rvV1) Object.assign(rvV1, { ...draftFields, effectiveFrom: null, nextReviewOn: null });
    const nbHr = mockDb.policies.find((row) => row.id === P.nbHr);
    if (nbHr) nbHr.active = false;

    const scopes = [
      {
        tenantId: rv,
        visiblePolicies: [P.rvSafeguarding],
        hiddenPolicy: P.rvFinance,
        visibleVersions: [PV.rvSafeV2],
        hiddenVersions: [PV.rvSafeV1, PV.rvFinV1],
        leak: /Financial Delegation|RV-FIN-01|fil-pol-rv-fin-1|fil-pol-rv-safe-v1/i,
        viewers: [
          [USER.rvTom, [ACK.rvStaffTom]],
          [USER.rvGrace, [ACK.rvGuardianGrace]],
          [USER.rvOliver, []],
        ] as const,
      },
      {
        tenantId: nb,
        visiblePolicies: [P.nbAcademic],
        hiddenPolicy: P.nbHr,
        visibleVersions: [PV.nbAcadV1],
        hiddenVersions: [PV.nbAcadV2, PV.nbHrV1],
        leak: /Faculty Code|NB-HR-01|fil-pol-nb-hr-v1|fil-pol-nb-acad-v2/i,
        viewers: [
          [USER.nbElena, [ACK.nbStaffElena]],
          [USER.nbPatricia, []],
          [USER.nbJordan, [ACK.nbLearnerJordan]],
        ] as const,
      },
    ];

    for (const s of scopes) {
      for (const [userId, ownAcks] of s.viewers) {
        expect(await ids("/policies", PG.pol, userId, s.tenantId)).toEqual(s.visiblePolicies);
        await expectNotFound(await get(`/policies/${s.hiddenPolicy}`, userId, s.tenantId), s.leak);
        expect(await ids("/policy-versions", PG.ver, userId, s.tenantId)).toEqual(
          s.visibleVersions,
        );
        await expectNotFound(
          await get(`/policy-versions?policyId=${s.hiddenPolicy}`, userId, s.tenantId),
          s.leak,
        );
        expect(await ids("/policy-acknowledgements", PG.ack, userId, s.tenantId)).toEqual(ownAcks);
        for (const hiddenVersion of s.hiddenVersions) {
          const url = `/policy-acknowledgements?policyVersionId=${hiddenVersion}`;
          await expectNotFound(await get(url, userId, s.tenantId), s.leak);
        }
      }
    }
  });

  it("enforces M90 entitlement on every endpoint when removed", async () => {
    mockDb.entitlements = mockDb.entitlements.filter(
      (row) => !(row.tenantId === rv && row.moduleId === "M90"),
    );
    const routes = [
      ...LIST_ENDPOINTS.map(([path]) => path),
      `/governance-meetings/${M.rvAutumnHeld}`,
      `/governance-minutes/${MIN.rvAutumnV1}`,
      `/policies/${P.rvSafeguarding}`,
    ];
    for (const route of routes) {
      await expectStatus(await get(route), 403, "module_disabled");
    }
  });
});
