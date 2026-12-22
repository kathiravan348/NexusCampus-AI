import {
  EdgeEnrolmentSchema,
  EdgeHealthSchema,
  EdgeNodeSchema,
  EdgeSyncConflictSchema,
  pageSchema,
} from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import { EDGE_CONFLICT, EDGE_ENROLMENT, EDGE_NODE, TENANT, USER } from "../fixtures";
import { server } from "../node";

const rv = TENANT.riverside;
const ROUTES = {
  "/edge-nodes": pageSchema(EdgeNodeSchema),
  "/edge-node-health": pageSchema(EdgeHealthSchema),
  "/edge-enrolments": pageSchema(EdgeEnrolmentSchema),
  "/edge-sync-conflicts": pageSchema(EdgeSyncConflictSchema),
} as const;
type Path = keyof typeof ROUTES;
const PATHS = Object.keys(ROUTES) as Path[];

const get = (path: string, userId: string = USER.rvHelen, tenantId: string = rv) =>
  fetch(`http://localhost/api/v1${path}`, {
    headers: { [MOCK_HEADER.tenant]: tenantId, [MOCK_HEADER.user]: userId },
  });
async function ids(path: Path, query = "", userId?: string, tenantId?: string) {
  const response = await get(`${path}${query}`, userId, tenantId);
  expect(response.status, `${path}${query}`).toBe(200);
  return ROUTES[path]
    .parse(await response.json())
    .items.map((row) => ("id" in row ? row.id : row.nodeId))
    .sort();
}

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  server.resetHandlers();
  resetMockDb();
});
afterAll(() => server.close());

describe("M79 read handlers", () => {
  it("lists each tenant's own rows only", async () => {
    const nodes = [EDGE_NODE.rvNorth, EDGE_NODE.rvSouth].sort();
    expect(await ids("/edge-nodes")).toEqual(nodes);
    expect(await ids("/edge-node-health")).toEqual(nodes);
    expect(await ids("/edge-enrolments")).toEqual(
      [EDGE_ENROLMENT.rvNorth, EDGE_ENROLMENT.rvSouth].sort(),
    );
    expect(await ids("/edge-sync-conflicts")).toEqual(
      [EDGE_CONFLICT.rvGate, EDGE_CONFLICT.rvWallet, EDGE_CONFLICT.rvMuster].sort(),
    );
    const nb = [USER.nbRobert, TENANT.northbridge] as const;
    expect(await ids("/edge-nodes", "", ...nb)).toEqual([EDGE_NODE.northbridge]);
    expect(await ids("/edge-node-health", "", ...nb)).toEqual([EDGE_NODE.northbridge]);
    expect(await ids("/edge-enrolments", "", ...nb)).toEqual([EDGE_ENROLMENT.northbridge]);
    expect(await ids("/edge-sync-conflicts", "", ...nb)).toEqual(
      [EDGE_CONFLICT.nbPass, EDGE_CONFLICT.nbCard].sort(),
    );
  });

  it("narrows with filters", async () => {
    expect(await ids("/edge-node-health", `?nodeId=${EDGE_NODE.rvSouth}`)).toEqual([
      EDGE_NODE.rvSouth,
    ]);
    expect(await ids("/edge-node-health", "?syncState=behind")).toEqual([EDGE_NODE.rvSouth]);
    expect(await ids("/edge-enrolments", `?nodeId=${EDGE_NODE.rvNorth}`)).toEqual([
      EDGE_ENROLMENT.rvNorth,
    ]);
    expect(await ids("/edge-sync-conflicts", "?status=resolved")).toEqual([EDGE_CONFLICT.rvMuster]);
    expect(await ids("/edge-nodes", "?status=retired")).toEqual([]);
    expect(
      await ids("/edge-enrolments", "?status=pending", USER.lsPriya, TENANT.littleSteps),
    ).toEqual([EDGE_ENROLMENT.lsPending]);
  });

  it("answers 404 for another tenant's node and 400 for an unknown value", async () => {
    for (const path of PATHS.slice(1)) {
      const response = await get(`${path}?nodeId=${EDGE_NODE.northbridge}`);
      expect(response.status, path).toBe(404);
    }
    for (const path of [
      "/edge-nodes?status=gone",
      "/edge-node-health?syncState=gone",
      "/edge-enrolments?status=gone",
      "/edge-sync-conflicts?status=gone",
    ]) {
      expect((await get(path)).status, path).toBe(400);
    }
  });

  it("opens each list only with its own right", async () => {
    const opened = async (code: string) => {
      resetMockDb();
      mockDb.roles = mockDb.roles.map((role) => ({
        ...role,
        permissions: [...role.permissions.filter((c) => !c.startsWith("m79.")), code],
      }));
      const statuses = await Promise.all(PATHS.map(async (path) => (await get(path)).status));
      expect(statuses.every((status) => status === 200 || status === 403)).toBe(true);
      return PATHS.filter((_, index) => statuses[index] === 200);
    };
    const [nodes, health, enrolments, conflicts] = PATHS;
    expect(await opened("m79.edge.read")).toEqual([nodes, health]);
    expect(await opened("m79.edge.manage")).toEqual([nodes, health, enrolments]);
    expect(await opened("m79.enrolment.decide")).toEqual([nodes, enrolments]);
    expect(await opened("m79.conflicts.resolve")).toEqual([nodes, conflicts]);
  });

  it("shows only the hint of an enrolment code", async () => {
    const { items } = ROUTES["/edge-enrolments"].parse(
      await (await get("/edge-enrolments")).json(),
    );
    expect(items.every((row) => row.codeHint.length === 4)).toBe(true);
    for (const path of PATHS) {
      const text = await (await get(path)).text();
      expect(text, path).not.toMatch(/"(code|enrolmentCode|key|privateKey|secret)"|openbao/i);
    }
  });

  it("denies other roles and tenants without the module", async () => {
    for (const path of PATHS) {
      for (const userId of [USER.rvTom, USER.rvGrace, USER.rvOliver]) {
        expect((await get(path, userId)).status, `${userId} ${path}`).toBe(403);
      }
    }
    mockDb.entitlements = mockDb.entitlements.filter(
      (row) => !(row.tenantId === rv && row.moduleId === "M79"),
    );
    for (const path of PATHS) {
      const response = await get(path);
      expect(response.status, path).toBe(403);
      expect(await response.json()).toMatchObject({ error: { code: "module_disabled" } });
    }
  });
});
