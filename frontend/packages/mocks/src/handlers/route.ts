import { LIST_IDS_MAX, type ModuleId, type Page } from "@nexus/contracts";
import { HttpResponse, http, type HttpHandler, type JsonBodyType } from "msw";
import {
  ApiFailure,
  entitled,
  failureResponse,
  paginate,
  readViewer,
  type Viewer,
} from "../context";
import { applyScenario, readScenario, type Scenario } from "../scenarios";

export const API_BASE = "/api/v1";

/** Any schema with `parse` (a Zod schema from `@nexus/contracts` or a local response schema). */
export interface Parser<T> {
  parse(value: unknown): T;
}

export interface RouteContext {
  readonly request: Request;
  readonly url: URL;
  readonly params: Readonly<Record<string, string>>;
  readonly viewer: Viewer;
  readonly scenario: Scenario | null;
}

export interface RouteOptions {
  readonly module: ModuleId;
  /** Needed permission; with a list, any one of them is enough. */
  readonly permission?: string | readonly string[];
}

function flatParams(params: Readonly<Record<string, unknown>>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(params)) {
    if (typeof value === "string") out[key] = value;
  }
  return out;
}

async function run(
  request: Request,
  answer: () => Response | Promise<Response>,
): Promise<Response> {
  const early = await applyScenario(readScenario(request));
  if (early) return early;
  try {
    // Awaited here so an `ApiFailure` from an async resolver still maps to its response.
    return await answer();
  } catch (error) {
    if (error instanceof ApiFailure) return failureResponse(error);
    throw error;
  }
}

/** `GET /api/v1<path>`: scenario → 401 → 403 `module_disabled` → 403 `forbidden` → handler. */
export function get(
  path: string,
  options: RouteOptions,
  resolve: (ctx: RouteContext) => Response | Promise<Response>,
): HttpHandler {
  return http.get(`*${API_BASE}${path}`, ({ request, params }) =>
    run(request, () => {
      const viewer = readViewer(request);
      if (!entitled(viewer.tenantId, options.module)) throw new ApiFailure("module_disabled");
      const needed = options.permission === undefined ? [] : [options.permission].flat();
      if (needed.length > 0 && !needed.some((p) => viewer.permissions.has(p))) {
        throw new ApiFailure("forbidden");
      }
      return resolve({
        request,
        url: new URL(request.url),
        params: flatParams(params),
        viewer,
        scenario: readScenario(request),
      });
    }),
  );
}

/** A mock-only route that needs no tenant or user headers (e.g. the demo sign-in list). */
export function getPublic(
  path: string,
  resolve: (ctx: {
    url: URL;
    scenario: Scenario | null;
    params: Readonly<Record<string, unknown>>;
  }) => Response,
): HttpHandler {
  return http.get(`*${API_BASE}${path}`, ({ request, params }) =>
    run(request, () =>
      resolve({ url: new URL(request.url), scenario: readScenario(request), params }),
    ),
  );
}

/** 200 with a body validated against its schema (fails loudly when a mock drifts from its contract). */
export function ok<T>(schema: Parser<T>, body: unknown): Response {
  return HttpResponse.json(schema.parse(body) as JsonBodyType);
}

/** 200 with one page of `items`; the `empty` scenario returns an empty page. */
export function list<T>(
  ctx: RouteContext,
  items: readonly T[],
  schema: Parser<Page<T>>,
  shape: (item: T) => T = (item) => item,
): Response {
  const page = paginate(ctx.scenario === "empty" ? [] : items, ctx.url);
  return ok(schema, { ...page, items: page.items.map(shape) });
}

/** Sorts dates and moments, the newest first; rows of the same day keep their order. */
export const newest =
  <T>(by: (row: T) => string) =>
  (a: T, b: T): number =>
    by(b).localeCompare(by(a));

type Compare<T> = (a: T, b: T) => number;

/** Rows of the first group of states come first, then those of the second; any other state comes last. */
export function ranked<T>(state: (row: T) => string, ...groups: readonly string[][]): Compare<T> {
  const place = (row: T) => {
    const at = groups.findIndex((group) => group.includes(state(row)));
    return at < 0 ? groups.length : at;
  };
  return (a, b) => place(a) - place(b);
}

/** What is still to come stands first, the nearest on top; what is over follows, the latest first. */
export function nextFirst<T>(moment: (row: T) => string): Compare<T> {
  const now = Date.now();
  const away = (row: T) => Date.parse(moment(row)) - now;
  return (a, b) =>
    Number(away(a) < 0) - Number(away(b) < 0) || Math.abs(away(a)) - Math.abs(away(b));
}

/** `?ids=a,b`: tells whether a row is one of those named; without `ids` every row is. */
export function namedIn(url: URL): (row: { readonly id: string }) => boolean {
  const ids = param(url, "ids")?.split(",");
  if (ids === undefined) return () => true;
  if (ids.length > LIST_IDS_MAX || ids.includes("")) throw new ApiFailure("invalid_request");
  const wanted = new Set(ids);
  return (row) => wanted.has(row.id);
}

/** Sorts by a text, such as a name. */
export const byText =
  <T>(by: (row: T) => string): Compare<T> =>
  (a, b) =>
    by(a).localeCompare(by(b));

/** A sorted copy: the first rule that tells two rows apart decides. */
export function sorted<T>(rows: readonly T[], ...rules: readonly Compare<T>[]): T[] {
  return [...rows].sort((a, b) => {
    for (const rule of rules) {
      const order = rule(a, b);
      if (order !== 0) return order;
    }
    return 0;
  });
}

/** One page of a search whose `page` and `pageSize` came in the body; only the shown rows are shaped. */
export function searched<T>(
  ctx: RouteContext,
  items: readonly T[],
  asked: { page: number; pageSize: number },
  shape: (item: T) => T,
  schema: Parser<Page<T>>,
): Response {
  const all = ctx.scenario === "empty" ? [] : items;
  const start = (asked.page - 1) * asked.pageSize;
  const shown = all.slice(start, start + asked.pageSize).map(shape);
  return ok(schema, {
    items: shown,
    total: all.length,
    page: asked.page,
    pageSize: asked.pageSize,
  });
}

/** A query value, or `null` when missing or blank (a blank filter means "no filter"). */
export function param(url: URL, key: string): string | null {
  const value = url.searchParams.get(key)?.trim();
  return value ? value : null;
}

/** The item or 404 `not_found` (also for another tenant's id). */
export function found<T>(item: T | undefined): T {
  if (item === undefined) throw new ApiFailure("not_found");
  return item;
}
