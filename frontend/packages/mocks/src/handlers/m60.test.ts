import {
  GateLogEntrySchema,
  GateRestrictionSchema,
  VisitorPassSchema,
  pageSchema,
} from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import {
  CAMPUS,
  GATE,
  GATE_LOG,
  GATE_RESTRICTION,
  LEARNER,
  STAFF_EMPLOYMENT,
  TENANT,
  USER,
  VISITOR_PASS,
} from "../fixtures";
import { server } from "../node";
import type { Parser } from "./route";

const { littleSteps: ls, riverside: rv, northbridge: nb, apex: ax, harmony: hm } = TENANT;
const ADMINS = [
  [ls, USER.lsPriya],
  [rv, USER.rvHelen],
  [nb, USER.nbRobert],
  [ax, USER.axKarthik],
  [hm, USER.hmWeiLing],
] as const;

const PassPage = pageSchema(VisitorPassSchema);
const GatePage = pageSchema(GateLogEntrySchema);
const RestrictionPage = pageSchema(GateRestrictionSchema);

const RV_ROUTES = {
  passes: "/visitor-passes",
  pass: `/visitor-passes/${VISITOR_PASS.rvContractor}`,
  gate: "/gate-log",
  gateEntry: `/gate-log/${GATE_LOG.rvContractorIn}`,
  restrictions: "/gate-restrictions",
  restriction: `/gate-restrictions/${GATE_RESTRICTION.rvCustodyLimit}`,
} as const;

function get(path: string, userId: string = USER.rvHelen, tenantId: string = rv) {
  return fetch(`http://localhost/api/v1${path}`, {
    headers: { [MOCK_HEADER.tenant]: tenantId, [MOCK_HEADER.user]: userId },
  });
}

async function parse<T>(response: Response, schema: Parser<T>): Promise<T> {
  expect(response.status).toBe(200);
  return schema.parse(await response.json());
}

/** No visitor name, phone, restriction note or full document number leaks. */
function assertNoPersonalData(text: string): void {
  for (const row of [...mockDb.visitorPasses]) {
    expect(text).not.toContain(row.visitorName);
    if (row.visitorPhone) expect(text).not.toContain(row.visitorPhone);
  }
  for (const row of mockDb.gateRestrictions) {
    expect(text).not.toContain(row.note);
    expect(text).not.toContain(row.subjectName);
  }
}

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  server.resetHandlers();
  resetMockDb();
});
afterAll(() => server.close());

describe("M60 read handlers", () => {
  it("serves every endpoint to the admin of each tenant with contract-valid rows", async () => {
    for (const [tenantId, userId] of ADMINS) {
      const passes = await parse(await get("/visitor-passes", userId, tenantId), PassPage);
      expect(passes.items).toEqual(
        mockDb.visitorPasses
          .filter((r) => r.tenantId === tenantId)
          .sort((a, b) => b.expectedFrom.localeCompare(a.expectedFrom)),
      );
      expect(passes.items.length, tenantId).toBeGreaterThan(0);
      const onePass = await parse(
        await get(`/visitor-passes/${passes.items[0]!.id}`, userId, tenantId),
        VisitorPassSchema,
      );
      expect(onePass.tenantId).toBe(tenantId);

      const gate = await parse(await get("/gate-log", userId, tenantId), GatePage);
      expect(gate.items.length, tenantId).toBe(
        mockDb.gateLogEntries.filter((r) => r.tenantId === tenantId).length,
      );
      const times = gate.items.map((r) => Date.parse(r.at));
      expect(times).toEqual([...times].sort((a, b) => b - a));
      const oneEntry = await parse(
        await get(`/gate-log/${gate.items[0]!.id}`, userId, tenantId),
        GateLogEntrySchema,
      );
      expect(oneEntry.tenantId).toBe(tenantId);

      const restrictions = await parse(
        await get("/gate-restrictions", userId, tenantId),
        RestrictionPage,
      );
      expect(restrictions.items).toEqual(
        mockDb.gateRestrictions.filter((r) => r.tenantId === tenantId),
      );
      for (const row of restrictions.items) {
        await parse(
          await get(`/gate-restrictions/${row.id}`, userId, tenantId),
          GateRestrictionSchema,
        );
      }
      for (const pass of passes.items) {
        expect((pass.idDocumentLast4 ?? "").length).toBeLessThanOrEqual(4);
      }
    }
  });

  it("narrows rows with each filter", async () => {
    const checkedOut = await parse(await get("/visitor-passes?status=checked_out"), PassPage);
    expect(checkedOut.items.length).toBeGreaterThan(0);
    expect(checkedOut.items.every((r) => r.status === "checked_out")).toBe(true);
    const north = await parse(
      await get(`/visitor-passes?campusId=${CAMPUS.riversideNorth}`),
      PassPage,
    );
    expect(north.items.every((r) => r.campusId === CAMPUS.riversideNorth)).toBe(true);
    const all = await parse(await get("/visitor-passes"), PassPage);
    const first = all.items.map((r) => r.expectedFrom).sort()[0]!;
    const later = await parse(
      await get(`/visitor-passes?from=${encodeURIComponent(first.replace(/T.*/, "T23:59:59Z"))}`),
      PassPage,
    );
    expect(later.items.length).toBeLessThan(all.items.length);

    const gate = await parse(await get(`/gate-log?gateId=${GATE.riversideNorth}`), GatePage);
    expect(gate.items.length).toBeGreaterThan(0);
    expect(gate.items.every((r) => r.gateId === GATE.riversideNorth)).toBe(true);
    const learners = await parse(await get("/gate-log?subjectKind=learner"), GatePage);
    expect(learners.items.map((r) => r.id)).toEqual([GATE_LOG.rvLearnerOut]);
    const allGate = await parse(await get("/gate-log"), GatePage);
    const firstAt = allGate.items.at(-1)!.at;
    const upTo = await parse(await get(`/gate-log?to=${encodeURIComponent(firstAt)}`), GatePage);
    expect(upTo.items.every((r) => r.at <= firstAt)).toBe(true);
    expect(upTo.items.length).toBeLessThan(allGate.items.length);
    const byCampus = await parse(
      await get(`/gate-log?campusId=${CAMPUS.riversideSouth}`),
      GatePage,
    );
    expect(byCampus.items.every((r) => r.campusId === CAMPUS.riversideSouth)).toBe(true);

    const ella = await parse(
      await get(`/gate-restrictions?learnerId=${LEARNER.rvElla}`),
      RestrictionPage,
    );
    expect(ella.items.every((r) => r.learnerId === LEARNER.rvElla)).toBe(true);

    expect((await get("/visitor-passes?status=unknown")).status).toBe(400);
    expect((await get("/gate-log?from=2026-12-10T00:00:00Z&to=2026-12-01T00:00:00Z")).status).toBe(
      400,
    );
  });

  it("hides an expired restriction with active=true and shows it without", async () => {
    const opts = [USER.nbRobert, nb] as const;
    const everything = await parse(await get("/gate-restrictions", ...opts), RestrictionPage);
    const active = await parse(
      await get("/gate-restrictions?active=true", ...opts),
      RestrictionPage,
    );
    const ids = (page: { items: { id: string }[] }) => page.items.map((r) => r.id);
    expect(ids(everything)).toContain(GATE_RESTRICTION.nbDenyEntryEnded);
    expect(ids(active)).not.toContain(GATE_RESTRICTION.nbDenyEntryEnded);
    expect(ids(active)).toContain(GATE_RESTRICTION.nbDenyEntry);
  });

  it("answers another tenant's id or filter id with 404 and no personal data", async () => {
    const paths = [
      `/visitor-passes/${VISITOR_PASS.lsGuardianVisit}`,
      `/gate-log/${GATE_LOG.lsGuardianIn}`,
      `/gate-restrictions/${GATE_RESTRICTION.lsPickupBlocked}`,
      `/visitor-passes?campusId=${CAMPUS.littleSteps}`,
      `/gate-log?gateId=${GATE.littleSteps}`,
      `/gate-log?campusId=${CAMPUS.littleSteps}`,
      `/gate-restrictions?learnerId=${LEARNER.lsKavya}`,
    ];
    for (const path of paths) {
      const response = await get(path);
      expect(response.status, path).toBe(404);
      assertNoPersonalData(await response.text());
    }
  });

  it("lets teachers read passes and restrictions but not the gate log", async () => {
    for (const path of [RV_ROUTES.passes, RV_ROUTES.pass, RV_ROUTES.restrictions]) {
      expect((await get(path, USER.rvTom)).status, path).toBe(200);
    }
    // It protects a learner of the other campus (NEX-882).
    expect((await get(RV_ROUTES.restriction, USER.rvTom)).status).toBe(404);
    for (const path of [RV_ROUTES.gate, RV_ROUTES.gateEntry]) {
      const response = await get(path, USER.rvTom);
      expect(response.status, path).toBe(403);
      assertNoPersonalData(await response.text());
    }
  });

  it("denies guardians and learners on every endpoint", async () => {
    for (const userId of [USER.rvGrace, USER.rvOliver]) {
      for (const path of Object.values(RV_ROUTES)) {
        expect((await get(path, userId)).status, `${userId} ${path}`).toBe(403);
      }
    }
  });

  it("answers 403 module_disabled when M60 is not entitled", async () => {
    mockDb.entitlements = mockDb.entitlements.filter(
      (e) => !(e.tenantId === rv && e.moduleId === "M60"),
    );
    for (const path of Object.values(RV_ROUTES)) {
      const response = await get(path);
      expect(response.status, path).toBe(403);
      expect(((await response.json()) as { error: { code: string } }).error.code).toBe(
        "module_disabled",
      );
    }
  });

  it("keeps Stage 5 grants: an M47 endpoint still answers the admin", async () => {
    expect((await get(`/staff-employments/${STAFF_EMPLOYMENT.rvHelen}`)).status).toBe(200);
  });
});
