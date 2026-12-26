import { HomeFiguresSchema } from "@nexus/contracts";
import { entitled, ofTenant, tenantDate } from "../context";
import { mockDb } from "../db";
import { LEADER } from "./figures-leader";
import { GATE, TRANSPORT } from "./figures-movement";
import { ACCOUNTS } from "./figures-office";
import type { Ctx, FigureSource, Home, SeriesSource, Unit } from "./figures-parts";
import { TEACHER } from "./figures-teacher";
import { tenantLocale } from "./m28";
import { get, ok } from "./route";

/** The backend's `m28/figures.py` (D342): the same homes, rights, places and periods. */
const HOMES: readonly Home[] = [LEADER, TEACHER, ACCOUNTS, TRANSPORT, GATE];

export const figuresHandlers = [
  get("/me/figures", { module: "M28" }, ({ viewer, scenario }) => {
    const now = new Date();
    const staffIds = new Set(
      ofTenant(mockDb.roleProfiles, viewer.tenantId)
        .filter((row) => row.personId === viewer.personId && row.kind === "staff")
        .map((row) => row.id),
    );
    const ctx: Ctx = {
      viewer,
      staffIds,
      leader: viewer.permissions.has("m28.dashboards.read"),
      today: tenantDate(viewer.tenantId, now),
      currency: tenantLocale(viewer.tenantId).currency,
    };
    const open = (row: FigureSource | SeriesSource) =>
      entitled(viewer.tenantId, row.moduleId) && viewer.permissions.has(row.right);
    const currency = (unit: Unit) => (unit === "minor_units" ? ctx.currency : null);
    const fitting = scenario !== "empty" && (staffIds.size > 0 || ctx.leader) ? HOMES : [];
    const homes = fitting
      .filter((home) => home.fits(ctx))
      .map((home) => ({
        home: home.home,
        figures: home.figures.filter(open).flatMap(({ right, find, ...rest }) => {
          const found = find(ctx, right);
          const blank = { previous: null, on: null, missing: 0 };
          return found ? [{ ...rest, currency: currency(rest.unit), ...blank, ...found }] : [];
        }),
        series: home.series.filter(open).flatMap(({ right, find, ...rest }) => {
          const points = find(ctx, right);
          return points.length > 0 ? [{ ...rest, currency: currency(rest.unit), points }] : [];
        }),
      }))
      .filter((home) => home.figures.length > 0);
    return ok(HomeFiguresSchema, { homes, generatedAt: now.toISOString() });
  }),
];
