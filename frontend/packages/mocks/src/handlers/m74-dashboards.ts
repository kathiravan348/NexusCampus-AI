import {
  DashboardEmbedInputSchema,
  DashboardInputSchema,
  DashboardSchema,
  type Dashboard,
  type DashboardInput,
  type DashboardTile,
} from "@nexus/contracts";
import { ApiFailure, type Viewer } from "../context";
import { mockDb } from "../db";
import { scopeOf } from "./m74";
import { sharingInputFor } from "./m74-sharing";
import { onlineWrite, ownRow, replaceRow } from "./online-write";
import { newId } from "./write";

/** M74 dashboards (NEX-779, NEX-780; D267, D268). Only the owner writes; an answer never names a report the viewer may not open. */
const DASHBOARDS = { module: "M74", permission: "m74.dashboards.manage" } as const;
const HEIGHT = 4;

/** Tiles in reading order, two halves or one full width per line. */
function place(tiles: readonly { readonly wide: boolean; readonly tile: Placeable }[]) {
  let x = 0;
  let y = 0;
  return tiles.map(({ wide, tile }): DashboardTile => {
    if (wide && x > 0) {
      x = 0;
      y += HEIGHT;
    }
    const placed = { ...tile, x, y, w: wide ? 12 : 6, h: HEIGHT };
    if (wide || x > 0) {
      x = 0;
      y += HEIGHT;
    } else {
      x = 6;
    }
    return placed;
  });
}
type Placeable = Pick<DashboardTile, "id" | "reportId" | "chart">;

/** The viewer's own dashboard. One they may open but do not own is 403; any other is 404. */
function ownDashboard(viewer: Viewer, id: string): Dashboard {
  const row = ownRow(mockDb.dashboards, viewer, id);
  const { mayOpen, staffIds } = scopeOf(viewer);
  if (!mayOpen(row)) throw new ApiFailure("not_found");
  if (!staffIds.has(row.ownerStaffProfileId)) throw new ApiFailure("forbidden");
  return row;
}

/** Tiles of `old` that its owner cannot see now; they are kept. */
const hiddenTiles = (viewer: Viewer, old: Dashboard) => {
  const { reportIds } = scopeOf(viewer);
  return old.tiles.filter((tile) => !reportIds.has(tile.reportId));
};
const seenBy = (viewer: Viewer, row: Dashboard): Dashboard => {
  const { reportIds } = scopeOf(viewer);
  return { ...row, tiles: row.tiles.filter((tile) => reportIds.has(tile.reportId)) };
};

function inputFor(viewer: Viewer, kept: number) {
  const { reportIds } = scopeOf(viewer);
  return DashboardInputSchema.refine(
    ({ tiles }) => tiles.length + kept <= 24 && tiles.every((tile) => reportIds.has(tile.reportId)),
    { path: ["tiles"] },
  );
}
const tilesOf = (input: DashboardInput, kept: readonly DashboardTile[]) =>
  place([
    ...input.tiles.map(({ wide, reportId, chart }) => ({
      wide,
      tile: { id: newId("tile"), reportId, chart },
    })),
    ...kept.map((tile) => ({ wide: tile.w > 6, tile })),
  ]);

export const m74DashboardHandlers = [
  onlineWrite("post", "/report-dashboards", DASHBOARDS, (ctx) => {
    const input = ctx.input(inputFor(ctx.viewer, 0));
    const row = DashboardSchema.parse({
      id: newId("dashboard"),
      tenantId: ctx.viewer.tenantId,
      ownerStaffProfileId: ctx.staffId,
      name: input.name,
      tiles: tilesOf(input, []),
      visibility: "private",
      sharedRoleIds: [],
      embed: { enabled: false, allowedOrigins: [] },
      createdAt: ctx.now,
      updatedAt: ctx.now,
    });
    return {
      row,
      targetType: "dashboard",
      fields: Object.keys(row),
      status: 201,
      apply: () => {
        mockDb.dashboards = [...mockDb.dashboards, row];
      },
    };
  }),
  onlineWrite("patch", "/report-dashboards/:id", DASHBOARDS, (ctx) => {
    const old = ownDashboard(ctx.viewer, ctx.id);
    const kept = hiddenTiles(ctx.viewer, old);
    const input = ctx.input(inputFor(ctx.viewer, kept.length));
    const row = DashboardSchema.parse({
      ...old,
      name: input.name,
      tiles: tilesOf(input, kept),
      updatedAt: ctx.now,
    });
    return {
      row,
      body: seenBy(ctx.viewer, row),
      targetType: "dashboard",
      fields: ["name", "tiles", "updatedAt"],
      apply: () => {
        mockDb.dashboards = replaceRow(mockDb.dashboards, row);
      },
    };
  }),
  onlineWrite("post", "/report-dashboards/:id/sharing", DASHBOARDS, (ctx) => {
    const old = ownDashboard(ctx.viewer, ctx.id);
    const { sharedRoleIds } = ctx.input(sharingInputFor(ctx.viewer));
    const row = DashboardSchema.parse({
      ...old,
      visibility: sharedRoleIds.length > 0 ? "shared" : "private",
      sharedRoleIds,
      updatedAt: ctx.now,
    });
    return {
      row,
      body: seenBy(ctx.viewer, row),
      targetType: "dashboard",
      fields: ["visibility", "sharedRoleIds", "updatedAt"],
      apply: () => {
        mockDb.dashboards = replaceRow(mockDb.dashboards, row);
      },
    };
  }),
  onlineWrite("post", "/report-dashboards/:id/embed", DASHBOARDS, (ctx) => {
    const old = ownDashboard(ctx.viewer, ctx.id);
    const { allowedOrigins } = ctx.input(DashboardEmbedInputSchema);
    const row = DashboardSchema.parse({
      ...old,
      embed: { enabled: allowedOrigins.length > 0, allowedOrigins },
      updatedAt: ctx.now,
    });
    return {
      row,
      body: seenBy(ctx.viewer, row),
      targetType: "dashboard",
      fields: ["embed", "updatedAt"],
      apply: () => {
        mockDb.dashboards = replaceRow(mockDb.dashboards, row);
      },
    };
  }),
  onlineWrite("delete", "/report-dashboards/:id", DASHBOARDS, (ctx) => {
    const row = ownDashboard(ctx.viewer, ctx.id);
    return {
      row,
      body: seenBy(ctx.viewer, row),
      targetType: "dashboard",
      fields: ["removed"],
      apply: () => {
        mockDb.dashboards = mockDb.dashboards.filter((old) => old.id !== row.id);
      },
    };
  }),
];
