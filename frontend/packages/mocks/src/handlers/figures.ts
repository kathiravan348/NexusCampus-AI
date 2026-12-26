import { HomeFiguresSchema, ModuleFiguresSchema } from "@nexus/contracts";
import { ApiFailure, entitled, ofTenant, tenantDate, type Viewer } from "../context";
import { mockDb } from "../db";
import { LEADER } from "./figures-leader";
import { GATE, TRANSPORT } from "./figures-movement";
import { ACCOUNTS } from "./figures-office";
import type { Ctx, Dashboard, FigureSource, Home, SeriesSource, Unit } from "./figures-parts";
import { TEACHER } from "./figures-teacher";
import { tenantLocale } from "./m28";
import { CORE } from "./module-figures-core";
import { TEACHING } from "./module-figures-teaching";
import { CAMPUS } from "./module-figures-campus-modules";
import { OFFICE } from "./module-figures-office-modules";
import { get, ok } from "./route";

/** The backend's `m28/figures.py` (D342): the same homes, rights, places and periods. */
const HOMES: readonly Home[] = [LEADER, TEACHER, ACCOUNTS, TRANSPORT, GATE];
/** The backend's `m28/module_figures.py` (D343). */
const DASHBOARDS: ReadonlyMap<string, Dashboard> = new Map(
  Object.entries({ ...CORE, ...TEACHING, ...OFFICE, ...CAMPUS }),
);

export function contextOf(viewer: Viewer, now: Date): Ctx {
  return {
    viewer,
    staffIds: new Set(
      ofTenant(mockDb.roleProfiles, viewer.tenantId)
        .filter((row) => row.personId === viewer.personId && row.kind === "staff")
        .map((row) => row.id),
    ),
    leader: viewer.permissions.has("m28.dashboards.read"),
    today: tenantDate(viewer.tenantId, now),
    currency: tenantLocale(viewer.tenantId).currency,
  };
}

export const isStaff = (ctx: Ctx) => ctx.staffIds.size > 0 || ctx.leader;

/** Every figure this person may open now, in the order of the homes and the modules. */
export function openFigures(ctx: Ctx): ReadonlyMap<string, FigureSource> {
  const found = new Map<string, FigureSource>();
  if (!isStaff(ctx)) return found;
  const blocks = [...HOMES.filter((home) => home.fits(ctx)), ...DASHBOARDS.values()];
  for (const row of blocks.flatMap(({ figures }) => figures)) {
    const open = entitled(ctx.viewer.tenantId, row.moduleId);
    if (open && ctx.viewer.permissions.has(row.right) && !found.has(row.code)) {
      found.set(row.code, row);
    }
  }
  return found;
}

/** The figures and series that this person may open, of the modules that are on. */
export function block(ctx: Ctx, { figures, series }: Dashboard) {
  const open = (row: FigureSource | SeriesSource) =>
    entitled(ctx.viewer.tenantId, row.moduleId) && ctx.viewer.permissions.has(row.right);
  const currency = (unit: Unit) => (unit === "minor_units" ? ctx.currency : null);
  return {
    figures: figures.filter(open).flatMap(({ right, find, ...rest }) => {
      const found = find(ctx, right);
      const blank = { previous: null, on: null, missing: 0 };
      return found ? [{ ...rest, currency: currency(rest.unit), ...blank, ...found }] : [];
    }),
    series: series.filter(open).flatMap(({ right, find, ...rest }) => {
      const points = find(ctx, right);
      return points.length > 0 ? [{ ...rest, currency: currency(rest.unit), points }] : [];
    }),
  };
}

export const figuresHandlers = [
  get("/me/figures", { module: "M28" }, ({ viewer, scenario }) => {
    const now = new Date();
    const ctx = contextOf(viewer, now);
    const homes = (scenario !== "empty" && isStaff(ctx) ? HOMES : [])
      .filter((home) => home.fits(ctx))
      .map((home) => ({ home: home.home, ...block(ctx, home) }))
      .filter((home) => home.figures.length > 0);
    return ok(HomeFiguresSchema, { homes, generatedAt: now.toISOString() });
  }),
  get("/module-figures/:moduleId", { module: "M28" }, ({ viewer, params, scenario }) => {
    const moduleId = String(params["moduleId"]);
    if (!/^M(0[1-9]|[1-9]\d)$/.test(moduleId)) throw new ApiFailure("invalid_request");
    const now = new Date();
    const ctx = contextOf(viewer, now);
    const ours = scenario !== "empty" && isStaff(ctx) ? DASHBOARDS.get(moduleId) : undefined;
    const found = block(ctx, ours ?? { figures: [], series: [] });
    return ok(ModuleFiguresSchema, { moduleId, ...found, generatedAt: now.toISOString() });
  }),
];
