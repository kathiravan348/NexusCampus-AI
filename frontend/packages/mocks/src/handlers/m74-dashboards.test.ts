import { DashboardSchema } from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import { BI_DASHBOARD, BI_REPORT, roleId, TENANT, USER } from "../fixtures";
import { GATE_STAFF } from "../fixtures/visitors-gate";
import { server } from "../node";

const rv = TENANT.riverside;
const send = (method: string, path: string, body?: unknown) =>
  fetch(`http://localhost/api/v1${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      [MOCK_HEADER.tenant]: rv,
      [MOCK_HEADER.user]: USER.rvHelen,
      "Idempotency-Key": crypto.randomUUID(),
    },
    body: JSON.stringify(body),
  });
const own = (change = {}) => {
  mockDb.dashboards = mockDb.dashboards.map((row) =>
    row.id === BI_DASHBOARD.rv
      ? { ...row, ownerStaffProfileId: GATE_STAFF.rvLead, ...change }
      : row,
  );
};
const stored = () => mockDb.dashboards.find((row) => row.id === BI_DASHBOARD.rv)!;
const path = `/report-dashboards/${BI_DASHBOARD.rv}`;
const tile = { reportId: BI_REPORT.rvFees, chart: "bar", wide: false };
const input = { name: "Board", tiles: [tile] };

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  server.resetHandlers();
  resetMockDb();
});
afterAll(() => server.close());

describe("M74 dashboards", () => {
  it("makes a private dashboard and places the tiles in order", async () => {
    const wide = { ...tile, wide: true };
    const made = await send("POST", "/report-dashboards", {
      name: "Board",
      tiles: [tile, tile, tile, wide, tile],
    });
    expect(made.status).toBe(201);
    const row = DashboardSchema.parse(await made.json());
    expect(row).toMatchObject({
      tenantId: rv,
      ownerStaffProfileId: GATE_STAFF.rvLead,
      visibility: "private",
      embed: { enabled: false },
    });
    expect(row.tiles.map(({ x, y, w }) => [x, y, w])).toEqual([
      [0, 0, 6],
      [6, 0, 6],
      [0, 4, 6],
      [0, 8, 12],
      [0, 12, 6],
    ]);
  });

  it("refuses reports that are not open to the viewer, without naming them", async () => {
    for (const reportId of [BI_REPORT.rvAttendance, BI_REPORT.nbFees, "nothing"]) {
      const answer = await send("POST", "/report-dashboards", {
        name: "Board",
        tiles: [{ ...tile, reportId }],
      });
      expect(answer.status).toBe(422);
      expect(await answer.text()).not.toContain(reportId);
    }
    const embed = { enabled: true, allowedOrigins: ["https://x.example"] };
    expect((await send("POST", "/report-dashboards", { ...input, embed })).status).toBe(422);
  });

  it("lets only the owner change, share or delete", async () => {
    const calls = () =>
      Promise.all([
        send("PATCH", path, input),
        send("POST", `${path}/sharing`, { sharedRoleIds: [] }),
        send("DELETE", path),
      ]).then((answers) => answers.map(({ status }) => status));
    expect(await calls()).toEqual([404, 404, 404]);
    mockDb.dashboards = mockDb.dashboards.map((row) => ({
      ...row,
      visibility: "shared" as const,
      sharedRoleIds: [roleId(row.tenantId, "admin")],
    }));
    expect(await calls()).toEqual([403, 403, 403]);
    own();
    const guardian = { sharedRoleIds: [roleId(rv, "guardian")] };
    expect((await send("POST", `${path}/sharing`, guardian)).status).toBe(422);
    const teacher = { sharedRoleIds: [roleId(rv, "teacher")] };
    expect((await send("POST", `${path}/sharing`, teacher)).status).toBe(200);
    expect(stored()).toMatchObject({ visibility: "shared", ...teacher });
    expect((await send("DELETE", path)).status).toBe(200);
    expect(stored()).toBeUndefined();
  });

  it("keeps a tile that the owner cannot see, and never names it", async () => {
    own();
    const { embed } = stored();
    const answer = await send("PATCH", path, input);
    expect(answer.status).toBe(200);
    expect(await answer.text()).not.toContain(BI_REPORT.rvAttendance);
    expect(stored().tiles.map((row) => row.reportId)).toEqual([
      BI_REPORT.rvFees,
      BI_REPORT.rvAttendance,
    ]);
    expect(stored().embed).toEqual(embed);
    const full = { name: "Board", tiles: Array.from({ length: 24 }, () => tile) };
    expect((await send("PATCH", path, full)).status).toBe(422);
  });

  it("lets the owner choose the websites, by full HTTPS address only", async () => {
    const embed = (allowedOrigins: unknown) => send("POST", `${path}/embed`, { allowedOrigins });
    expect((await embed([])).status).toBe(404);
    own();
    const good = "https://www.example.org";
    for (const origins of [
      ["http://www.example.org"],
      ["https://*.example.org"],
      ["https://www.example.org/page"],
      ["*"],
      [good, good],
      Array.from({ length: 6 }, (_, index) => `https://s${index}.example.org`),
      good,
    ]) {
      expect((await embed(origins)).status, JSON.stringify(origins)).toBe(422);
    }
    expect((await embed([good])).status).toBe(200);
    expect(stored().embed).toEqual({ enabled: true, allowedOrigins: [good] });
    expect((await embed([])).status).toBe(200);
    expect(stored().embed).toEqual({ enabled: false, allowedOrigins: [] });
  });

  it("needs the dashboard right", async () => {
    for (const role of mockDb.roles) {
      role.permissions = role.permissions.filter((code) => code !== "m74.dashboards.manage");
    }
    expect((await send("POST", "/report-dashboards", input)).status).toBe(403);
  });
});
