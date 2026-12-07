import {
  ServiceCatalogueItemSchema,
  ServiceDeskAiSuggestionSchema,
  ServiceRequestEventSchema,
  ServiceRequestSchema,
  pageSchema,
} from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import {
  PERSON,
  SERVICE_DESK_AI_SUGGESTION as AI,
  SERVICE_REQUEST as REQ,
  SERVICE_REQUEST_EVENT as EV,
  TENANT,
  USER,
} from "../fixtures";
import { server } from "../node";
import type { Parser } from "./route";

const { littleSteps: ls, riverside: rv, northbridge: nb, apex: ax, harmony: hm } = TENANT;

const CataloguePage = pageSchema(ServiceCatalogueItemSchema);
const RequestPage = pageSchema(ServiceRequestSchema);
const EventPage = pageSchema(ServiceRequestEventSchema);
const SuggestionPage = pageSchema(ServiceDeskAiSuggestionSchema);

const ALL_ROUTES = [
  "/service-catalogue-items",
  "/service-requests",
  `/service-requests/${REQ.rvTablet}`,
  "/service-request-events",
  "/service-desk-ai-suggestions",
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

async function expectNotFoundWithoutLeak(response: Response, leakPattern: RegExp): Promise<void> {
  expect(response.status).toBe(404);
  const body = await response.json();
  expect(body).toMatchObject({ error: { code: "not_found" } });
  expect(JSON.stringify(body)).not.toMatch(leakPattern);
}

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  server.resetHandlers();
  resetMockDb();
});
afterAll(() => server.close());

describe("M63 read handlers", () => {
  it("lists every M63 endpoint in all 5 demo tenants with valid AI suggestions", async () => {
    const tenants: readonly [
      tenantId: string,
      userId: string,
      counts: readonly [catalogue: number, requests: number, events: number, suggestions: number],
    ][] = [
      [ls, USER.lsPriya, [2, 2, 4, 1]],
      [rv, USER.rvHelen, [2, 2, 5, 1]],
      [nb, USER.nbRobert, [2, 2, 2, 2]],
      [ax, USER.axKarthik, [2, 2, 1, 1]],
      [hm, USER.hmWeiLing, [2, 2, 3, 1]],
    ];

    for (const [tenantId, userId, [cN, rN, eN, sN]] of tenants) {
      expect(
        (await parse(await get("/service-catalogue-items", userId, tenantId), CataloguePage)).total,
      ).toBe(cN);

      const requests = await parse(await get("/service-requests", userId, tenantId), RequestPage);
      expect(requests.total).toBe(rN);
      const grievanceIds = new Set(
        requests.items.filter((row) => row.kind === "grievance").map((row) => row.id),
      );

      expect(
        (await parse(await get("/service-request-events", userId, tenantId), EventPage)).total,
      ).toBe(eN);

      const suggestions = await parse(
        await get("/service-desk-ai-suggestions", userId, tenantId),
        SuggestionPage,
      );
      expect(suggestions.total).toBe(sN);
      expect(suggestions.items.every((item) => item.aiGenerated)).toBe(true);
      expect(suggestions.items.every((item) => !grievanceIds.has(item.serviceRequestId))).toBe(
        true,
      );
    }
  });

  it("serves request detail and narrows events and AI by serviceRequestId", async () => {
    const detail = await parse(
      await get(`/service-requests/${REQ.rvTablet}`),
      ServiceRequestSchema,
    );
    expect(detail.id).toBe(REQ.rvTablet);

    const tabletEvents = await parse(
      await get(`/service-request-events?serviceRequestId=${REQ.rvTablet}`),
      EventPage,
    );
    expect(tabletEvents.items.map((item) => item.id)).toEqual([
      EV.rvTabletAssign,
      EV.rvTabletStart,
      EV.rvTabletEscalate,
    ]);

    const tabletSuggestions = await parse(
      await get(`/service-desk-ai-suggestions?serviceRequestId=${REQ.rvTablet}`),
      SuggestionPage,
    );
    expect(tabletSuggestions.items.map((item) => item.id)).toEqual([AI.rvTabletTriage]);
    expect(tabletSuggestions.items[0]?.aiGenerated).toBe(true);

    const nbNoiseSuggestions = await parse(
      await get(
        `/service-desk-ai-suggestions?serviceRequestId=${REQ.nbLabNoise}`,
        USER.nbRobert,
        nb,
      ),
      SuggestionPage,
    );
    expect(nbNoiseSuggestions.items.map((item) => item.id)).toEqual([AI.nbLabNoiseTriage]);
  });

  it("returns 404 without leaking data for cross-tenant or unknown ids", async () => {
    const leak = /Sofia|Elena|Aiden|transcript|internship|noise|reading room/i;
    const missingRoutes = [
      `/service-requests/${REQ.nbTranscript}`,
      "/service-requests/srq-does-not-exist",
      `/service-request-events?serviceRequestId=${REQ.nbTranscript}`,
      "/service-request-events?serviceRequestId=srq-does-not-exist",
      `/service-desk-ai-suggestions?serviceRequestId=${REQ.nbTranscript}`,
      "/service-desk-ai-suggestions?serviceRequestId=srq-does-not-exist",
    ];
    for (const route of missingRoutes) {
      await expectNotFoundWithoutLeak(await get(route), leak);
    }
  });

  it("scopes teacher, guardian and learner to own requests and denies AI", async () => {
    const cases: readonly [
      userId: string,
      tenantId: string,
      personId: string,
      ownRequestIds: readonly string[],
      otherRequestId: string,
      ownEventIds: readonly string[],
    ][] = [
      [USER.rvTom, rv, PERSON.rvTom, [], REQ.rvTablet, []],
      [USER.rvGrace, rv, PERSON.rvGrace, [], REQ.rvTablet, []],
      [
        USER.lsSunita,
        ls,
        PERSON.lsSunita,
        [REQ.lsDietary],
        REQ.lsReceipt,
        [EV.lsDietaryComment, EV.lsDietaryResolved],
      ],
      [USER.rvOliver, rv, PERSON.rvOliver, [REQ.rvTablet], REQ.rvGrievance, [EV.rvTabletStart]],
      [USER.nbJordan, nb, PERSON.nbJordan, [], REQ.nbTranscript, []],
    ];

    const leak = /Tom|Oliver|Deepak|Sofia|conduct|science block|receipt|transcript|enrolment/i;
    for (const [userId, tenantId, personId, ownReqIds, otherReqId, ownEventIds] of cases) {
      expect(
        (await parse(await get("/service-catalogue-items", userId, tenantId), CataloguePage)).total,
      ).toBeGreaterThan(0);

      const requests = await parse(await get("/service-requests", userId, tenantId), RequestPage);
      expect(requests.items.map((item) => item.id)).toEqual(ownReqIds);
      expect(requests.items.every((item) => item.raisedByPersonId === personId)).toBe(true);

      for (const id of ownReqIds) {
        const own = await parse(
          await get(`/service-requests/${id}`, userId, tenantId),
          ServiceRequestSchema,
        );
        expect(own.raisedByPersonId).toBe(personId);
      }

      await expectNotFoundWithoutLeak(
        await get(`/service-requests/${otherReqId}`, userId, tenantId),
        leak,
      );
      await expectNotFoundWithoutLeak(
        await get(`/service-request-events?serviceRequestId=${otherReqId}`, userId, tenantId),
        leak,
      );

      const events = await parse(await get("/service-request-events", userId, tenantId), EventPage);
      expect(events.items.map((item) => item.id)).toEqual(ownEventIds);
      expect(events.items.every((item) => item.visibility === "requester")).toBe(true);

      const ai = await get("/service-desk-ai-suggestions", userId, tenantId);
      expect(ai.status).toBe(403);
      expect(await ai.json()).toMatchObject({ error: { code: "forbidden" } });
    }
  });

  it("hides internal events on a teacher's own request and other ids", async () => {
    const tablet = mockDb.serviceRequests.find((row) => row.id === REQ.rvTablet);
    expect(tablet).toBeDefined();
    if (tablet) tablet.raisedByPersonId = PERSON.rvAmira;

    const requests = await parse(await get("/service-requests", USER.rvAmira), RequestPage);
    expect(requests.items.map((item) => item.id)).toEqual([REQ.rvTablet]);
    expect(requests.items.every((item) => item.raisedByPersonId === PERSON.rvAmira)).toBe(true);

    const events = await parse(
      await get(`/service-request-events?serviceRequestId=${REQ.rvTablet}`, USER.rvAmira),
      EventPage,
    );
    expect(events.items.map((item) => item.id)).toEqual([EV.rvTabletStart]);
    expect(events.items.every((item) => item.visibility === "requester")).toBe(true);

    await expectNotFoundWithoutLeak(
      await get(`/service-requests/${REQ.rvGrievance}`, USER.rvAmira),
      /conduct|science block|Tom/i,
    );
  });

  it("hides a grievance that names the viewer even from an admin", async () => {
    const helen = mockDb.users.find((user) => user.id === USER.rvHelen);
    expect(helen).toBeDefined();
    if (helen) helen.personId = PERSON.rvTom;

    const requests = await parse(await get("/service-requests"), RequestPage);
    expect(requests.items.map((item) => item.id)).toEqual([REQ.rvTablet]);

    const leak = /conduct|science block|marking|Tom/i;
    await expectNotFoundWithoutLeak(await get(`/service-requests/${REQ.rvGrievance}`), leak);

    const events = await parse(await get("/service-request-events"), EventPage);
    expect(events.items.map((item) => item.id)).toEqual([
      EV.rvTabletAssign,
      EV.rvTabletStart,
      EV.rvTabletEscalate,
    ]);
    await expectNotFoundWithoutLeak(
      await get(`/service-request-events?serviceRequestId=${REQ.rvGrievance}`),
      leak,
    );
    await expectNotFoundWithoutLeak(
      await get(`/service-desk-ai-suggestions?serviceRequestId=${REQ.rvGrievance}`),
      leak,
    );
  });

  it("never serves AI suggestions for a grievance (D140 rule 2)", async () => {
    const sample = mockDb.serviceDeskAiSuggestions.find((row) => row.id === AI.rvTabletTriage);
    expect(sample).toBeDefined();
    if (sample) {
      mockDb.serviceDeskAiSuggestions.push({
        ...sample,
        id: "sai-rv-grievance-blocked",
        serviceRequestId: REQ.rvGrievance,
      });
    }

    const all = await parse(await get("/service-desk-ai-suggestions"), SuggestionPage);
    expect(all.items.map((item) => item.id)).toEqual([AI.rvTabletTriage]);

    const forGrievance = await parse(
      await get(`/service-desk-ai-suggestions?serviceRequestId=${REQ.rvGrievance}`),
      SuggestionPage,
    );
    expect(forGrievance.items).toHaveLength(0);
  });

  it("enforces M63 entitlement on every endpoint", async () => {
    mockDb.entitlements = mockDb.entitlements.filter(
      (row) => !(row.tenantId === rv && row.moduleId === "M63"),
    );
    for (const route of ALL_ROUTES) {
      const res = await get(route);
      expect(res.status).toBe(403);
      expect(await res.json()).toMatchObject({ error: { code: "module_disabled" } });
    }
  });
});
