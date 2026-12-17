import {
  CrisisLogEntrySchema,
  EmergencyAiDraftSchema,
  EmergencyBroadcastSchema,
  EmergencyEventSchema,
  MusterEntrySchema,
  ReunificationSchema,
  pageSchema,
} from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import {
  EMERGENCY_AI_DRAFT,
  EMERGENCY_BROADCAST,
  EMERGENCY_EVENT,
  LEARNER,
  MUSTER_ENTRY,
  TENANT,
  USER,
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
  ["/emergency-events", pageSchema(EmergencyEventSchema), "emergencyEvents"],
  ["/emergency-broadcasts", pageSchema(EmergencyBroadcastSchema), "emergencyBroadcasts"],
  ["/muster-entries", pageSchema(MusterEntrySchema), "musterEntries"],
  ["/reunifications", pageSchema(ReunificationSchema), "reunifications"],
  ["/crisis-log", pageSchema(CrisisLogEntrySchema), "crisisLogEntries"],
  ["/emergency-ai-drafts", pageSchema(EmergencyAiDraftSchema), "emergencyAiDrafts"],
];

const RV = {
  events: "/emergency-events",
  event: `/emergency-events/${EMERGENCY_EVENT.rvStorm}`,
  broadcasts: "/emergency-broadcasts",
  muster: "/muster-entries",
  reunifications: "/reunifications",
  crisis: "/crisis-log",
  drafts: "/emergency-ai-drafts",
  draft: `/emergency-ai-drafts/${EMERGENCY_AI_DRAFT.rvStormAccepted}`,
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

const ids = (page: { items: readonly { id: string }[] }) => page.items.map((r) => r.id);

function assertNoCrisisText(text: string): void {
  for (const row of mockDb.crisisLogEntries) expect(text).not.toContain(row.text);
  for (const id of Object.values(LEARNER)) expect(text).not.toContain(id);
}

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  server.resetHandlers();
  resetMockDb();
});
afterAll(() => server.close());

describe("M85 read handlers", () => {
  it("serves every list to the admin of each tenant with contract-valid rows", async () => {
    for (const [tenantId, userId] of ADMINS) {
      for (const [path, schema, table] of LISTS) {
        const page = await parse(await get(path, userId, tenantId), schema);
        const expected = (mockDb[table] as readonly { id: string; tenantId: string }[])
          .filter((r) => r.tenantId === tenantId)
          .map((r) => r.id);
        expect(ids(page).sort(), `${tenantId} ${path}`).toEqual(expected.sort());
      }
      const events = await parse(
        await get("/emergency-events", userId, tenantId),
        pageSchema(EmergencyEventSchema),
      );
      expect(events.items.length, tenantId).toBeGreaterThan(0);
      const starts = events.items.map((e) => Date.parse(e.startedAt));
      expect(starts).toEqual([...starts].sort((a, b) => b - a));
      await parse(
        await get(`/emergency-events/${events.items[0]!.id}`, userId, tenantId),
        EmergencyEventSchema,
      );
    }
    await parse(await get(RV.draft), EmergencyAiDraftSchema);
  });

  it("narrows rows with each filter and keeps the latest muster mark", async () => {
    const real = await parse(
      await get("/emergency-events?mode=real"),
      pageSchema(EmergencyEventSchema),
    );
    expect(ids(real)).toEqual([EMERGENCY_EVENT.rvStorm]);
    const nbActive = await parse(
      await get("/emergency-events?status=active", USER.nbRobert, nb),
      pageSchema(EmergencyEventSchema),
    );
    expect(ids(nbActive)).toEqual([EMERGENCY_EVENT.nbShelterDrillActive]);
    const december = await parse(
      await get("/emergency-events?from=2026-12-01T00:00:00Z&to=2026-12-31T00:00:00Z"),
      pageSchema(EmergencyEventSchema),
    );
    expect(ids(december)).toEqual([EMERGENCY_EVENT.rvStorm]);

    const storm = `eventId=${EMERGENCY_EVENT.rvStorm}`;
    const stormCasts = await parse(
      await get(`/emergency-broadcasts?${storm}`),
      pageSchema(EmergencyBroadcastSchema),
    );
    expect(ids(stormCasts)).toEqual([EMERGENCY_BROADCAST.rvStorm]);
    const marks = await parse(await get(`/muster-entries?${storm}`), pageSchema(MusterEntrySchema));
    expect(ids(marks)).toContain(MUSTER_ENTRY.rvMiaMissing);
    const latest = await parse(
      await get(`/muster-entries?${storm}&latest=true`),
      pageSchema(MusterEntrySchema),
    );
    expect(ids(latest)).toContain(MUSTER_ENTRY.rvMiaSafe);
    expect(ids(latest)).not.toContain(MUSTER_ENTRY.rvMiaMissing);
    const staff = await parse(
      await get("/muster-entries?personKind=staff"),
      pageSchema(MusterEntrySchema),
    );
    expect(staff.items.every((r) => r.personKind === "staff")).toBe(true);
    const mia = await parse(
      await get(`/reunifications?learnerId=${LEARNER.rvMia}`),
      pageSchema(ReunificationSchema),
    );
    expect(mia.items.map((r) => r.collectorKind)).toEqual(["authorised_person"]);
    const drill = await parse(
      await get(`/crisis-log?eventId=${EMERGENCY_EVENT.rvLockdownDrill}`),
      pageSchema(CrisisLogEntrySchema),
    );
    expect(drill.items).toHaveLength(0);
    const rejected = await parse(
      await get("/emergency-ai-drafts?decision=rejected"),
      pageSchema(EmergencyAiDraftSchema),
    );
    expect(ids(rejected)).toEqual([EMERGENCY_AI_DRAFT.rvStormRejected]);

    expect((await get("/emergency-events?mode=exercise")).status).toBe(400);
    expect((await get("/muster-entries?latest=yes")).status).toBe(400);
  });

  it("answers another tenant's id or filter id with 404 and no crisis text", async () => {
    const paths = [
      `/emergency-events/${EMERGENCY_EVENT.lsFireDrill}`,
      `/emergency-ai-drafts/${EMERGENCY_AI_DRAFT.lsChecklist}`,
      `/emergency-broadcasts?eventId=${EMERGENCY_EVENT.lsFireDrill}`,
      `/muster-entries?eventId=${EMERGENCY_EVENT.lsFireDrill}`,
      `/reunifications?learnerId=${LEARNER.lsRohan}`,
      `/crisis-log?eventId=${EMERGENCY_EVENT.lsFireDrill}`,
    ];
    for (const path of paths) {
      const response = await get(path);
      expect(response.status, path).toBe(404);
      assertNoCrisisText(await response.text());
    }
  });

  it("lets teachers read events, broadcasts and the muster but not the crisis log or drafts", async () => {
    for (const path of [RV.events, RV.event, RV.broadcasts, RV.muster, RV.reunifications]) {
      expect((await get(path, USER.rvTom)).status, path).toBe(200);
    }
    const all = await parse(
      await get(RV.broadcasts, USER.rvTom),
      pageSchema(EmergencyBroadcastSchema),
    );
    expect(all.items).toHaveLength(2);
    for (const path of [RV.crisis, RV.drafts, RV.draft]) {
      const response = await get(path, USER.rvTom);
      expect(response.status, path).toBe(403);
      assertNoCrisisText(await response.text());
    }
  });

  it("shows guardians and learners events and their own audience's broadcasts only", async () => {
    const cases = [
      [USER.rvGrace, EMERGENCY_BROADCAST.rvStorm],
      [USER.rvOliver, EMERGENCY_BROADCAST.rvLockdownDrill],
    ] as const;
    for (const [userId, broadcastId] of cases) {
      expect((await get(RV.events, userId)).status, userId).toBe(200);
      const casts = await parse(
        await get(RV.broadcasts, userId),
        pageSchema(EmergencyBroadcastSchema),
      );
      expect(ids(casts), userId).toEqual([broadcastId]);
      for (const path of [RV.muster, RV.reunifications, RV.crisis, RV.drafts, RV.draft]) {
        expect((await get(path, userId)).status, `${userId} ${path}`).toBe(403);
      }
    }
  });

  it("answers 403 module_disabled when M85 is not entitled", async () => {
    mockDb.entitlements = mockDb.entitlements.filter(
      (e) => !(e.tenantId === rv && e.moduleId === "M85"),
    );
    for (const path of Object.values(RV)) {
      const response = await get(path);
      expect(response.status, path).toBe(403);
      expect(((await response.json()) as { error: { code: string } }).error.code).toBe(
        "module_disabled",
      );
    }
  });
});
