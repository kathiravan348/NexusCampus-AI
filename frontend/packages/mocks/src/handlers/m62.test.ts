import {
  BehaviourIncidentSchema,
  BehaviourPointSchema,
  CounsellingSessionSchema,
  RiskSignalSchema,
  SafeguardingCaseSchema,
  SafeguardingChronologyEntrySchema,
  pageSchema,
} from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import {
  BEHAVIOUR_INCIDENT,
  LEARNER,
  RISK_SIGNAL,
  SAFEGUARDING_CASE,
  TENANT,
  USER,
  roleId,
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

type ListParser = Parser<{ items: readonly { id: string }[] }>;
const LISTS: readonly (readonly [string, ListParser, keyof typeof mockDb])[] = [
  ["/behaviour-points", pageSchema(BehaviourPointSchema), "behaviourPoints"],
  ["/behaviour-incidents", pageSchema(BehaviourIncidentSchema), "behaviourIncidents"],
  ["/counselling-sessions", pageSchema(CounsellingSessionSchema), "counsellingSessions"],
  ["/safeguarding-cases", pageSchema(SafeguardingCaseSchema), "safeguardingCases"],
  ["/risk-signals", pageSchema(RiskSignalSchema), "riskSignals"],
];

/** One path per route, all readable by the Northbridge admin. */
const NB = {
  points: "/behaviour-points",
  incidents: "/behaviour-incidents",
  incident: `/behaviour-incidents/${BEHAVIOUR_INCIDENT.nbNoraOnline}`,
  sessions: "/counselling-sessions",
  cases: "/safeguarding-cases",
  case: `/safeguarding-cases/${SAFEGUARDING_CASE.nbNoraOnline}`,
  chronology: `/safeguarding-cases/${SAFEGUARDING_CASE.nbNoraOnline}/chronology`,
  signals: "/risk-signals",
} as const;

function get(path: string, userId: string = USER.nbRobert, tenantId: string = nb) {
  return fetch(`http://localhost/api/v1${path}`, {
    headers: { [MOCK_HEADER.tenant]: tenantId, [MOCK_HEADER.user]: userId },
  });
}

async function parse<T>(response: Response, schema: Parser<T>): Promise<T> {
  expect(response.status).toBe(200);
  return schema.parse(await response.json());
}

const ids = (page: { items: readonly { id: string }[] }) => page.items.map((r) => r.id);

/** Every sealed free-text value in the M62 mock data. */
function sealedTexts(): string[] {
  return [
    ...mockDb.behaviourIncidents.flatMap((r) => [r.narrative, r.actionTaken ?? ""]),
    ...mockDb.counsellingSessions.map((r) => r.notes ?? ""),
    ...mockDb.safeguardingChronology.map((r) => r.text),
    ...mockDb.riskSignals.flatMap((r) => r.reasons),
  ].filter((text) => text.length > 3);
}

function assertNoSealedText(text: string): void {
  for (const value of sealedTexts()) expect(text).not.toContain(value);
}

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  server.resetHandlers();
  resetMockDb();
});
afterAll(() => server.close());

describe("M62 read handlers", () => {
  it("serves every list to the admin of each tenant with contract-valid rows", async () => {
    for (const [tenantId, userId] of ADMINS) {
      for (const [path, schema, table] of LISTS) {
        const page = await parse(await get(path, userId, tenantId), schema);
        const expected = (mockDb[table] as readonly { id: string; tenantId: string }[])
          .filter((r) => r.tenantId === tenantId)
          .map((r) => r.id);
        expect(ids(page).sort(), `${tenantId} ${path}`).toEqual(expected.sort());
      }
    }
    await parse(await get(NB.incident), BehaviourIncidentSchema);
    await parse(await get(NB.case), SafeguardingCaseSchema);
    const chronology = await parse(
      await get(NB.chronology),
      pageSchema(SafeguardingChronologyEntrySchema),
    );
    const times = chronology.items.map((r) => Date.parse(r.at));
    expect(times).toEqual([...times].sort((a, b) => a - b));
    expect(chronology.items.every((r) => r.caseId === SAFEGUARDING_CASE.nbNoraOnline)).toBe(true);
  });

  it("lists risk signals only for the opted-in tenant (D199)", async () => {
    for (const [tenantId, userId] of ADMINS) {
      const page = await parse(
        await get("/risk-signals", userId, tenantId),
        pageSchema(RiskSignalSchema),
      );
      expect(page.items.length > 0, tenantId).toBe(tenantId === hm);
    }
  });

  it("narrows rows with each filter", async () => {
    const leo = await parse(
      await get(`/behaviour-points?learnerId=${LEARNER.rvLeo}&kind=negative`, USER.rvHelen, rv),
      pageSchema(BehaviourPointSchema),
    );
    expect(leo.items.map((r) => r.points)).toEqual([-2]);
    const both = await parse(
      await get(`/behaviour-incidents?learnerId=${LEARNER.rvLeo}`, USER.rvHelen, rv),
      pageSchema(BehaviourIncidentSchema),
    );
    expect(both.items[0]?.learnerIds).toContain(LEARNER.rvElla);
    const high = await parse(
      await get("/behaviour-incidents?severity=high"),
      pageSchema(BehaviourIncidentSchema),
    );
    expect(ids(high)).toEqual([BEHAVIOUR_INCIDENT.nbNoraOnline]);
    const mia = await parse(
      await get(`/counselling-sessions?learnerId=${LEARNER.rvMia}`, USER.rvHelen, rv),
      pageSchema(CounsellingSessionSchema),
    );
    expect(mia.items).toHaveLength(1);
    const closed = await parse(
      await get("/safeguarding-cases?status=closed&level=early_help", USER.hmWeiLing, hm),
      pageSchema(SafeguardingCaseSchema),
    );
    expect(ids(closed)).toEqual([SAFEGUARDING_CASE.hmMarcusEarlyHelp]);
    const pending = await parse(
      await get("/risk-signals?decision=pending&level=watch", USER.hmWeiLing, hm),
      pageSchema(RiskSignalSchema),
    );
    expect(ids(pending)).toEqual([RISK_SIGNAL.hmRachelPending]);

    expect((await get("/behaviour-points?kind=neutral")).status).toBe(400);
    expect((await get("/safeguarding-cases?status=paused")).status).toBe(400);
    expect((await get("/risk-signals?decision=maybe")).status).toBe(400);
  });

  it("audits each successful read with ids only and audits no refused read", async () => {
    for (const path of Object.values(NB)) {
      const before = mockDb.auditEvents.length;
      expect((await get(path)).status, path).toBe(200);
      const added = mockDb.auditEvents.slice(before);
      expect(added, path).toHaveLength(1);
      expect(added[0]?.action).toBe("m62.wellbeing.read");
      expect(added[0]?.moduleId).toBe("M62");
      expect(added[0]?.changes).toEqual([]);
      assertNoSealedText(JSON.stringify(added));
    }
    const before = mockDb.auditEvents.length;
    expect((await get(NB.incidents, USER.rvTom, rv)).status).toBe(403);
    expect((await get(`/safeguarding-cases/${SAFEGUARDING_CASE.lsIshaanConcern}`)).status).toBe(
      404,
    );
    expect(mockDb.auditEvents.length).toBe(before);
    const detail = mockDb.auditEvents.filter((e) => e.targetId === SAFEGUARDING_CASE.nbNoraOnline);
    expect(detail).toHaveLength(2);
  });

  it("answers another tenant's id or filter id with 404 and no sealed text", async () => {
    const paths = [
      `/behaviour-incidents/${BEHAVIOUR_INCIDENT.rvEllaLeoArgument}`,
      `/safeguarding-cases/${SAFEGUARDING_CASE.hmMarcusEarlyHelp}`,
      `/safeguarding-cases/${SAFEGUARDING_CASE.lsIshaanConcern}/chronology`,
      `/behaviour-points?learnerId=${LEARNER.rvLeo}`,
      `/behaviour-incidents?learnerId=${LEARNER.rvLeo}`,
      `/counselling-sessions?learnerId=${LEARNER.rvMia}`,
      `/safeguarding-cases?learnerId=${LEARNER.hmMarcus}`,
    ];
    for (const path of paths) {
      const response = await get(path);
      expect(response.status, path).toBe(404);
      assertNoSealedText(await response.text());
    }
  });

  it("allows teachers only their own points and denies guardians and learners", async () => {
    for (const userId of [USER.rvTom, USER.rvGrace, USER.rvOliver]) {
      for (const path of Object.values(NB)) {
        const response = await get(path, userId, rv);
        expect(response.status, `${userId} ${path}`).toBe(
          userId === USER.rvTom && path === NB.points ? 200 : 403,
        );
        if (response.status !== 200) assertNoSealedText(await response.text());
      }
    }
  });

  it("lets a role with only counselling manage read sessions and nothing else", async () => {
    for (const role of mockDb.roles.filter((r) => r.tenantId === nb)) {
      role.permissions = role.permissions.filter((p) => !p.startsWith("m62."));
    }
    mockDb.roles
      .find((r) => r.id === roleId(nb, "admin"))!
      .permissions.push("m62.counselling.manage");
    expect((await get(NB.sessions)).status).toBe(200);
    for (const path of Object.values(NB).filter((p) => p !== NB.sessions)) {
      expect((await get(path)).status, path).toBe(403);
    }
  });

  it("answers 403 module_disabled when M62 is not entitled", async () => {
    mockDb.entitlements = mockDb.entitlements.filter(
      (e) => !(e.tenantId === nb && e.moduleId === "M62"),
    );
    for (const path of Object.values(NB)) {
      const response = await get(path);
      expect(response.status, path).toBe(403);
      expect(((await response.json()) as { error: { code: string } }).error.code).toBe(
        "module_disabled",
      );
    }
  });
});
