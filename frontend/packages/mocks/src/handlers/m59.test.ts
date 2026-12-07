import {
  FacilityBookingSchema,
  MaintenanceAiTriageSchema,
  MaintenancePlanSchema,
  MaintenanceTicketSchema,
  pageSchema,
} from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import {
  FACILITY_BOOKING as FB,
  MAINTENANCE_AI_TRIAGE as MT,
  MAINTENANCE_TICKET as TK,
  TENANT,
  USER,
} from "../fixtures";
import { server } from "../node";
import type { Parser } from "./route";

const { littleSteps: ls, riverside: rv, northbridge: nb, apex: ax, harmony: hm } = TENANT;

const BookingPage = pageSchema(FacilityBookingSchema);
const TicketPage = pageSchema(MaintenanceTicketSchema);
const PlanPage = pageSchema(MaintenancePlanSchema);
const TriagePage = pageSchema(MaintenanceAiTriageSchema);

const MANAGE_ONLY_ROUTES = ["/maintenance-plans", "/maintenance-ai-triages"] as const;

const NON_LEARNER_ROUTES = [
  "/maintenance-tickets",
  `/maintenance-tickets/${TK.rvIt}`,
  ...MANAGE_ONLY_ROUTES,
] as const;

const ALL_ROUTES = ["/facility-bookings", ...NON_LEARNER_ROUTES] as const;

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

describe("M59 read handlers", () => {
  it("lists every M59 endpoint across all 5 demo tenants with aiGenerated triages", async () => {
    const tenants: readonly [
      tenantId: string,
      userId: string,
      counts: readonly [bookings: number, tickets: number, plans: number, triages: number],
    ][] = [
      [ls, USER.lsPriya, [1, 2, 1, 1]],
      [rv, USER.rvHelen, [2, 2, 2, 1]],
      [nb, USER.nbRobert, [2, 2, 1, 1]],
      [ax, USER.axKarthik, [1, 1, 1, 1]],
      [hm, USER.hmWeiLing, [1, 1, 1, 1]],
    ];

    for (const [tenantId, userId, [bN, tN, pN, trN]] of tenants) {
      const lists: readonly [string, Parser<{ total: number }>, number][] = [
        ["/facility-bookings", BookingPage, bN],
        ["/maintenance-tickets", TicketPage, tN],
        ["/maintenance-plans", PlanPage, pN],
      ];
      for (const [route, schema, expected] of lists) {
        expect((await parse(await get(route, userId, tenantId), schema)).total).toBe(expected);
      }

      const triages = await parse(
        await get("/maintenance-ai-triages", userId, tenantId),
        TriagePage,
      );
      expect(triages.total).toBe(trN);
      expect(triages.items.every((item) => item.aiGenerated)).toBe(true);
    }
  });

  it("serves ticket detail and narrows AI triages by ticketId", async () => {
    const ticket = await parse(
      await get(`/maintenance-tickets/${TK.rvIt}`),
      MaintenanceTicketSchema,
    );
    expect(ticket.id).toBe(TK.rvIt);

    const plumbingTriages = await parse(
      await get(`/maintenance-ai-triages?ticketId=${TK.rvPlumbing}`),
      TriagePage,
    );
    expect(plumbingTriages.items).toHaveLength(1);
    expect(plumbingTriages.items[0]?.id).toBe(MT.rvPlumbing);
    expect(plumbingTriages.items[0]?.aiGenerated).toBe(true);

    const itTriages = await parse(
      await get(`/maintenance-ai-triages?ticketId=${TK.rvIt}`),
      TriagePage,
    );
    expect(itTriages.items).toHaveLength(0);
  });

  it("returns 404 without leaking names or notes for cross-tenant or unknown ids", async () => {
    const missingRoutes = [
      `/maintenance-tickets/${TK.nbElectrical}`,
      "/maintenance-tickets/mtk-does-not-exist",
      `/maintenance-ai-triages?ticketId=${TK.nbElectrical}`,
      "/maintenance-ai-triages?ticketId=mtk-does-not-exist",
    ];
    for (const route of missingRoutes) {
      const res = await get(route);
      expect(res.status).toBe(404);
      const body = await res.json();
      expect(body).toMatchObject({ error: { code: "not_found" } });
      expect(JSON.stringify(body)).not.toMatch(/Elena|Marcus|Computing|power strip|Bench/i);
    }
  });

  it("scopes teachers to own bookings and tickets and denies plans and triages", async () => {
    const tomBookings = await parse(await get("/facility-bookings", USER.rvTom), BookingPage);
    expect(tomBookings.items.map((item) => item.id)).toEqual([FB.rvConfirmedMorning]);

    const amiraBookings = await parse(await get("/facility-bookings", USER.rvAmira), BookingPage);
    expect(amiraBookings.items.map((item) => item.id)).toEqual([FB.rvConfirmedAfternoon]);

    const tomTickets = await parse(await get("/maintenance-tickets", USER.rvTom), TicketPage);
    expect(tomTickets.items.map((item) => item.id)).toEqual([TK.rvIt]);

    const tomOwnTicket = await parse(
      await get(`/maintenance-tickets/${TK.rvIt}`, USER.rvTom),
      MaintenanceTicketSchema,
    );
    expect(tomOwnTicket.id).toBe(TK.rvIt);

    const amiraTickets = await parse(await get("/maintenance-tickets", USER.rvAmira), TicketPage);
    expect(amiraTickets.items.map((item) => item.id)).toEqual([TK.rvPlumbing]);

    const otherTicket = await get(`/maintenance-tickets/${TK.rvPlumbing}`, USER.rvTom);
    expect(otherTicket.status).toBe(404);
    const body = await otherTicket.json();
    expect(body).toMatchObject({ error: { code: "not_found" } });
    expect(JSON.stringify(body)).not.toMatch(/Amira|sink|valve|plumbing|leaking/i);

    for (const route of MANAGE_ONLY_ROUTES) {
      const res = await get(route, USER.rvTom);
      expect(res.status).toBe(403);
      expect(await res.json()).toMatchObject({ error: { code: "forbidden" } });
    }
  });

  it("allows m59.facility.manage on tickets without m59.ticket.create", async () => {
    for (const role of mockDb.roles.filter((r) => r.tenantId === rv)) {
      role.permissions = role.permissions.filter((p) => p !== "m59.ticket.create");
    }
    expect((await parse(await get("/maintenance-tickets"), TicketPage)).total).toBe(2);
    const ticket = await parse(
      await get(`/maintenance-tickets/${TK.rvPlumbing}`),
      MaintenanceTicketSchema,
    );
    expect(ticket.id).toBe(TK.rvPlumbing);
  });

  it("scopes learners to own bookings only and denies every other M59 endpoint", async () => {
    const jordanBookings = await parse(
      await get("/facility-bookings", USER.nbJordan, nb),
      BookingPage,
    );
    expect(jordanBookings.items.map((item) => item.id)).toEqual([FB.nbRequested]);

    const nbOtherRoutes = [
      "/maintenance-tickets",
      `/maintenance-tickets/${TK.nbElectrical}`,
      ...MANAGE_ONLY_ROUTES,
    ];
    for (const route of nbOtherRoutes) {
      const res = await get(route, USER.nbJordan, nb);
      expect(res.status).toBe(403);
      expect(await res.json()).toMatchObject({ error: { code: "forbidden" } });
    }

    const oliverBookings = await parse(await get("/facility-bookings", USER.rvOliver), BookingPage);
    expect(oliverBookings.total).toBe(0);
    for (const route of NON_LEARNER_ROUTES) {
      const res = await get(route, USER.rvOliver);
      expect(res.status).toBe(403);
      expect(await res.json()).toMatchObject({ error: { code: "forbidden" } });
    }
  });

  it("denies guardians on every endpoint and enforces M59 entitlement", async () => {
    for (const route of ALL_ROUTES) {
      const res = await get(route, USER.rvGrace);
      expect(res.status).toBe(403);
      expect(await res.json()).toMatchObject({ error: { code: "forbidden" } });
    }

    mockDb.entitlements = mockDb.entitlements.filter(
      (row) => !(row.tenantId === rv && row.moduleId === "M59"),
    );
    for (const route of ALL_ROUTES) {
      const res = await get(route);
      expect(res.status).toBe(403);
      expect(await res.json()).toMatchObject({ error: { code: "module_disabled" } });
    }
  });
});
