import { LocaleSchema, Website, pageSchema } from "@nexus/contracts";
import { ApiFailure, can, ofTenant } from "../context";
import { mockDb } from "../db";
import { get, list, param, type RouteContext } from "./route";

/**
 * M78 website builder read handlers (NEX-759, D216 rule 10, D243). Someone who may only read sees published content
 * only. Pages carry no tenant id, so they are always limited through a site the viewer may see.
 */

const EDIT = ["m78.website.manage", "m78.pages.publish"] as const;
const READ = { module: "M78", permission: ["m78.website.read", ...EDIT] } as const;
const DRAFTS = { module: "M78", permission: EDIT } as const;

function oneOf<T extends string>(url: URL, key: string, options: readonly T[]): T | null {
  const value = param(url, key);
  if (value === null) return null;
  const known = options.find((option) => option === value);
  if (known === undefined) {
    throw new ApiFailure("invalid_request", [{ path: key, message: "Unknown value" }]);
  }
  return known;
}

const mayEdit = ({ viewer }: RouteContext) => EDIT.some((code) => can(viewer.userId, code));

function visibleSites(ctx: RouteContext) {
  const edit = mayEdit(ctx);
  return ofTenant(mockDb.websites, ctx.viewer.tenantId).filter(
    (site) => edit || site.status === "published",
  );
}

/** The site ids a request may read: every visible one, or the one named in the query (any other → 404). */
function siteIds(ctx: RouteContext): ReadonlySet<string> {
  const visible = new Set(visibleSites(ctx).map((site) => site.id));
  const id = param(ctx.url, "siteId");
  if (id === null) return visible;
  if (!visible.has(id)) throw new ApiFailure("not_found");
  return new Set([id]);
}

export const m78Handlers = [
  get("/websites", READ, (ctx) => {
    const status = oneOf(ctx.url, "status", Website.SiteSchema.shape.status.options);
    const rows = visibleSites(ctx).filter((site) => status === null || site.status === status);
    return list(ctx, rows, pageSchema(Website.SiteSchema));
  }),
  get("/website-pages", READ, (ctx) => {
    const ids = siteIds(ctx);
    const edit = mayEdit(ctx);
    const status = oneOf(ctx.url, "status", Website.PageSchema.shape.status.options);
    const locale = param(ctx.url, "locale");
    if (locale !== null && !LocaleSchema.safeParse(locale).success) {
      throw new ApiFailure("invalid_request", [{ path: "locale", message: "Unknown value" }]);
    }
    const rows = mockDb.websitePages.filter(
      (page) =>
        ids.has(page.siteId) &&
        (edit || page.status === "published") &&
        (status === null || page.status === status) &&
        (locale === null || page.locale === locale),
    );
    return list(ctx, rows, pageSchema(Website.PageSchema));
  }),
  get("/website-page-drafts", DRAFTS, (ctx) => {
    const ids = siteIds(ctx);
    const decision = oneOf(
      ctx.url,
      "decision",
      Website.PageDraftSuggestionSchema.shape.decision.options,
    );
    const rows = ofTenant(mockDb.websitePageDrafts, ctx.viewer.tenantId).filter(
      (row) => ids.has(row.siteId) && (decision === null || row.decision === decision),
    );
    return list(ctx, rows, pageSchema(Website.PageDraftSuggestionSchema));
  }),
];
