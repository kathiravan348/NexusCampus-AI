import type { FigureSeries, FiguresHome, HomeFigure } from "@nexus/contracts";
import { ofTenant, type Viewer } from "../context";

/** The parts a home is made of, as the backend's `m28/home_parts.py`. */
export interface Ctx {
  readonly viewer: Viewer;
  readonly leader: boolean;
  readonly staffIds: ReadonlySet<string>;
  readonly today: string;
  readonly currency: string;
}
export type Found = Pick<HomeFigure, "value"> &
  Partial<Pick<HomeFigure, "previous" | "on" | "missing">>;
export type Points = FigureSeries["points"];
export type Unit = HomeFigure["unit"];

export interface FigureSource extends Pick<HomeFigure, "code" | "moduleId" | "unit" | "href"> {
  readonly right: string;
  readonly find: (ctx: Ctx, right: string) => Found | null;
}
export interface SeriesSource extends Pick<FigureSeries, "code" | "moduleId" | "unit"> {
  readonly right: string;
  readonly find: (ctx: Ctx, right: string) => Points;
}
/** What the page of one module shows first. */
export interface Dashboard {
  readonly figures: readonly FigureSource[];
  readonly series: readonly SeriesSource[];
}
export interface Home extends Dashboard {
  readonly home: FiguresHome;
  readonly fits: (ctx: Ctx) => boolean;
}

export const rows = <T extends { tenantId: string }>(
  { viewer }: Pick<Ctx, "viewer">,
  items: readonly T[],
) => ofTenant(items, viewer.tenantId);

export function daysBefore(day: string, days: number): string {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() - days);
  return date.toISOString().slice(0, 10);
}

/** The first day of the month that lies `months` before the month of `day`. */
export function monthsBack(day: string, months: number): string {
  const date = new Date(`${day.slice(0, 7)}-01T00:00:00Z`);
  date.setUTCMonth(date.getUTCMonth() - months);
  return date.toISOString().slice(0, 10);
}

export const figure = (
  code: HomeFigure["code"],
  moduleId: HomeFigure["moduleId"],
  right: string,
  unit: Unit,
  href: string,
  find: FigureSource["find"],
): FigureSource => ({ code, moduleId, right, unit, href, find });

export const series = (
  code: FigureSeries["code"],
  moduleId: FigureSeries["moduleId"],
  right: string,
  unit: Unit,
  find: SeriesSource["find"],
): SeriesSource => ({ code, moduleId, right, unit, find });
