import {
  ArchiveRecordSchema,
  ArchiveRecordVersionSchema,
  StatutoryReturnIssueSchema,
  StatutoryReturnPackSchema,
  StatutoryReturnRunSchema,
  pageSchema,
} from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import {
  ARCHIVE_RECORD as RECORD,
  STATUTORY_RETURN_PACK as PACK,
  STATUTORY_RETURN_RUN as RUN,
  TENANT,
  USER,
} from "../fixtures";
import { server } from "../node";
import type { Parser } from "./route";

const { littleSteps: ls, riverside: rv, northbridge: nb, apex: ax, harmony: hm } = TENANT;

const PackPage = pageSchema(StatutoryReturnPackSchema);
const RunPage = pageSchema(StatutoryReturnRunSchema);
const IssuePage = pageSchema(StatutoryReturnIssueSchema);
const RecordPage = pageSchema(ArchiveRecordSchema);
const VersionPage = pageSchema(ArchiveRecordVersionSchema);

const RETURN_ROUTES = [
  "/statutory-return-packs",
  "/statutory-return-runs",
  `/statutory-return-runs/${RUN.rvAutumnNeedsFixes}`,
  "/statutory-return-issues",
] as const;

const ARCHIVE_ROUTES = [
  "/archive-records",
  `/archive-records/${RECORD.rvTranscript}`,
  "/archive-record-versions",
] as const;

const ALL_ROUTES = [...RETURN_ROUTES, ...ARCHIVE_ROUTES] as const;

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

describe("M88 read handlers", () => {
  it("lists every M88 endpoint across all 5 entitled demo tenants", async () => {
    const tenants: readonly [
      tenantId: string,
      userId: string,
      counts: readonly [
        packs: number,
        runs: number,
        issues: number,
        records: number,
        versions: number,
      ],
    ][] = [
      [ls, USER.lsPriya, [5, 2, 1, 2, 3]],
      [rv, USER.rvHelen, [5, 2, 4, 2, 4]],
      [nb, USER.nbRobert, [5, 1, 1, 1, 2]],
      [ax, USER.axKarthik, [5, 1, 1, 1, 1]],
      [hm, USER.hmWeiLing, [5, 1, 1, 1, 1]],
    ];

    for (const [tenantId, userId, counts] of tenants) {
      const [packN, runN, issueN, recN, verN] = counts;
      const lists: readonly [string, Parser<{ total: number }>, number][] = [
        ["/statutory-return-packs", PackPage, packN],
        ["/statutory-return-runs", RunPage, runN],
        ["/statutory-return-issues", IssuePage, issueN],
        ["/archive-records", RecordPage, recN],
        ["/archive-record-versions", VersionPage, verN],
      ];
      for (const [route, schema, expected] of lists) {
        expect((await parse(await get(route, userId, tenantId), schema)).total).toBe(expected);
      }
    }
  });

  it("serves detail routes and narrows list filters by pack, run and record", async () => {
    const rvRun = await parse(
      await get(`/statutory-return-runs/${RUN.rvAutumnNeedsFixes}`),
      StatutoryReturnRunSchema,
    );
    const nbRun = await parse(
      await get(`/statutory-return-runs/${RUN.nbFallSubmitted}`, USER.nbRobert, nb),
      StatutoryReturnRunSchema,
    );
    const rec = await parse(
      await get(`/archive-records/${RECORD.rvTranscript}`),
      ArchiveRecordSchema,
    );
    expect([rvRun.id, nbRun.id, rec.id]).toEqual([
      RUN.rvAutumnNeedsFixes,
      RUN.nbFallSubmitted,
      RECORD.rvTranscript,
    ]);
    expect(nbRun.submittedAt).not.toBeNull();
    expect(nbRun.submittedByStaffProfileId).not.toBeNull();

    const gbRuns = await parse(await get(`/statutory-return-runs?packId=${PACK.gbK12}`), RunPage);
    const usRunsInRv = await parse(
      await get(`/statutory-return-runs?packId=${PACK.usHe}`),
      RunPage,
    );
    expect(gbRuns.items).toHaveLength(2);
    expect(gbRuns.items.every((item) => item.packId === PACK.gbK12)).toBe(true);
    expect(usRunsInRv.items).toHaveLength(0);

    const fixIssues = await parse(
      await get(`/statutory-return-issues?runId=${RUN.rvAutumnNeedsFixes}`),
      IssuePage,
    );
    const readyIssues = await parse(
      await get(`/statutory-return-issues?runId=${RUN.rvAutumnReady}`),
      IssuePage,
    );
    expect(fixIssues.items).toHaveLength(3);
    expect(fixIssues.items.every((item) => item.runId === RUN.rvAutumnNeedsFixes)).toBe(true);
    expect(readyIssues.items).toHaveLength(1);
    expect(readyIssues.items[0]?.runId).toBe(RUN.rvAutumnReady);

    const transcriptVersions = await parse(
      await get(`/archive-record-versions?recordId=${RECORD.rvTranscript}`),
      VersionPage,
    );
    const minutesVersions = await parse(
      await get(`/archive-record-versions?recordId=${RECORD.rvMinutes}`),
      VersionPage,
    );
    expect(transcriptVersions.items).toHaveLength(3);
    expect(transcriptVersions.items.every((item) => item.recordId === RECORD.rvTranscript)).toBe(
      true,
    );
    expect(minutesVersions.items).toHaveLength(1);
    expect(minutesVersions.items[0]?.recordId).toBe(RECORD.rvMinutes);
  });

  it("returns 404 without leaking titles or notes for cross-tenant or unknown ids", async () => {
    const missingRoutes = [
      `/statutory-return-runs/${RUN.nbFallSubmitted}`,
      "/statutory-return-runs/srr-does-not-exist",
      "/statutory-return-runs?packId=srp-does-not-exist",
      `/statutory-return-issues?runId=${RUN.nbFallSubmitted}`,
      "/statutory-return-issues?runId=srr-does-not-exist",
      `/archive-records/${RECORD.nbCertificate}`,
      "/archive-records/arc-does-not-exist",
      `/archive-record-versions?recordId=${RECORD.nbCertificate}`,
      "/archive-record-versions?recordId=arc-does-not-exist",
    ];
    for (const route of missingRoutes) {
      const res = await get(route);
      expect(res.status).toBe(404);
      const body = await res.json();
      expect(body).toMatchObject({ error: { code: "not_found" } });
      expect(JSON.stringify(body)).not.toMatch(
        /Fall 2026|IPEDS|Certificate|CS101|accreditation|Northbridge|Elena|Robert|Transcript/i,
      );
    }
  });

  it("enforces separate return and archive permissions", async () => {
    for (const role of mockDb.roles.filter((r) => r.tenantId === rv)) {
      role.permissions = role.permissions.filter(
        (p) => p !== "m88.return.manage" && p !== "m88.archive.manage",
      );
    }
    for (const route of ARCHIVE_ROUTES) {
      expect((await get(route)).status).toBe(200);
    }
    for (const route of RETURN_ROUTES) {
      const res = await get(route);
      expect(res.status).toBe(403);
      expect(await res.json()).toMatchObject({ error: { code: "forbidden" } });
    }

    resetMockDb();
    for (const role of mockDb.roles.filter((r) => r.tenantId === rv)) {
      role.permissions = role.permissions.filter(
        (p) => p !== "m88.return.manage" && p !== "m88.archive.read",
      );
    }
    for (const route of ARCHIVE_ROUTES) {
      expect((await get(route)).status).toBe(200);
    }
    for (const route of RETURN_ROUTES) {
      expect((await get(route)).status).toBe(403);
    }

    resetMockDb();
    for (const role of mockDb.roles.filter((r) => r.tenantId === rv)) {
      role.permissions = role.permissions.filter(
        (p) => p !== "m88.archive.read" && p !== "m88.archive.manage",
      );
    }
    for (const route of RETURN_ROUTES) {
      expect((await get(route)).status).toBe(200);
    }
    for (const route of ARCHIVE_ROUTES) {
      expect((await get(route)).status).toBe(403);
    }
  });

  it("denies teacher, guardian and learner and enforces M88 entitlement", async () => {
    for (const userId of [USER.rvTom, USER.rvGrace, USER.rvOliver]) {
      for (const route of ALL_ROUTES) {
        const res = await get(route, userId);
        expect(res.status).toBe(403);
        expect(await res.json()).toMatchObject({ error: { code: "forbidden" } });
      }
    }

    mockDb.entitlements = mockDb.entitlements.filter(
      (row) => !(row.tenantId === rv && row.moduleId === "M88"),
    );
    for (const route of ALL_ROUTES) {
      const res = await get(route);
      expect(res.status).toBe(403);
      expect(await res.json()).toMatchObject({ error: { code: "module_disabled" } });
    }
  });
});
