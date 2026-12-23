import { Website } from "@nexus/contracts";
import { ApiFailure, type Viewer } from "../context";
import { mockDb } from "../db";
import { onlineWrite, ownRow, replaceRow, type OnlineWriteResult } from "./online-write";
import { found } from "./route";
import { newId } from "./write";

/** M78 publishing, the site's state and address, and decisions on AI drafts (NEX-768, D273). */
const MANAGE = { module: "M78", permission: "m78.website.manage" } as const;
const PUBLISH = { module: "M78", permission: "m78.pages.publish" } as const;
type Page = Website.Page;
type Place = Pick<Page, "siteId" | "locale" | "path">;

/** A page has no tenant id: it is the viewer's own only through its site. */
export function ownPage(viewer: Viewer, id: string): Page {
  const page = found(mockDb.websitePages.find((row) => row.id === id));
  ownRow(mockDb.websites, viewer, page.siteId);
  return page;
}

/** The page in one place and state; there is at most one published page and one draft. */
export const pageAt = (place: Place, status: Page["status"]) =>
  mockDb.websitePages.find(
    (row) =>
      row.siteId === place.siteId &&
      row.locale === place.locale &&
      row.path === place.path &&
      row.status === status,
  );

const UNPUBLISHED = { publishedAt: null, publishedByStaffProfileId: null } as const;

/** The draft to change for a page: the one beside it, or a copy with the next version number. */
export function draftFor(page: Page, now: string): Page {
  const draft = page.status === "draft" ? page : pageAt(page, "draft");
  if (draft) return { ...draft, updatedAt: now };
  const versions = mockDb.websitePages
    .filter(
      (row) => row.siteId === page.siteId && row.locale === page.locale && row.path === page.path,
    )
    .map(({ version }) => version);
  return {
    ...page,
    ...UNPUBLISHED,
    id: newId("web-page"),
    status: "draft",
    version: Math.max(...versions) + 1,
    updatedAt: now,
  };
}

/** Checks a changed page as the contract does: what does not fit is a conflict. */
export function validPage(page: Page): Page {
  const parsed = Website.PageSchema.safeParse(page);
  if (!parsed.success) throw new ApiFailure("conflict");
  return parsed.data;
}

export function savePage(page: Page) {
  const known = mockDb.websitePages.some((row) => row.id === page.id);
  mockDb.websitePages = known
    ? replaceRow(mockDb.websitePages, page)
    : [...mockDb.websitePages, page];
}

function changeSite(old: Website.Site, values: Partial<Website.Site>): OnlineWriteResult {
  const row = Website.SiteSchema.parse({ ...old, ...values });
  return {
    row,
    targetType: "website",
    fields: Object.keys(values),
    apply: () => {
      mockDb.websites = replaceRow(mockDb.websites, row);
    },
  };
}

/** Known blocks are replaced, new ones are added at the end. */
function mergeBlocks(blocks: Page["blocks"], proposed: Page["blocks"]): Page["blocks"] {
  const next = new Map(proposed.map((block) => [block.id, block]));
  const kept = blocks.map((block) => next.get(block.id) ?? block);
  const known = new Set(blocks.map(({ id }) => id));
  return [...kept, ...proposed.filter(({ id }) => !known.has(id))];
}

/** The draft page that accepting makes or changes; nothing is published. */
function acceptedPage(
  { siteId, locale, ...draft }: Website.PageDraftSuggestion,
  path: Website.PagePath | undefined,
  now: string,
): Page {
  if (draft.pageId === null) {
    if (path === undefined) {
      throw new ApiFailure("invalid_request", [{ path: "path", message: "Invalid value" }]);
    }
    const place = { siteId, locale, path };
    if (pageAt(place, "published") || pageAt(place, "draft")) throw new ApiFailure("conflict");
    const title = draft.proposedTitle ?? draft.proposedSeo?.title;
    if (title === undefined) throw new ApiFailure("conflict");
    return validPage({
      ...place,
      ...UNPUBLISHED,
      id: newId("web-page"),
      kind: "standard",
      title,
      blocks: draft.proposedBlocks,
      seo: draft.proposedSeo ?? {
        title: title.slice(0, 70),
        description: title.slice(0, 160),
        canonicalUrl: null,
        noIndex: false,
      },
      status: "draft",
      version: 1,
      updatedAt: now,
    });
  }
  const page = mockDb.websitePages.find((row) => row.id === draft.pageId && row.siteId === siteId);
  if (!page) throw new ApiFailure("conflict");
  const base = draftFor(page, now);
  return validPage({
    ...base,
    title: draft.proposedTitle ?? base.title,
    blocks: mergeBlocks(base.blocks, draft.proposedBlocks),
    seo: draft.proposedSeo ?? base.seo,
  });
}

export const m78WriteHandlers = [
  onlineWrite("post", "/websites/:id/status", PUBLISH, ({ viewer, id, now, input }) => {
    const { status } = input(Website.SiteStatusInputSchema);
    const old = ownRow(mockDb.websites, viewer, id);
    const online = status === "published";
    const start = pageAt({ siteId: id, locale: old.defaultLocale, path: "/" }, "published");
    if (online === (old.status === "published") || (online && !start)) {
      throw new ApiFailure("conflict");
    }
    return changeSite(old, { status, publishedAt: online ? now : null });
  }),
  onlineWrite("patch", "/websites/:id/domain", MANAGE, ({ viewer, id, input }) => {
    const { customDomain } = input(Website.SiteDomainInputSchema);
    const old = ownRow(mockDb.websites, viewer, id);
    const used = mockDb.websites.some(
      (site) => site.id !== id && customDomain !== null && site.customDomain === customDomain,
    );
    if (used) throw new ApiFailure("conflict");
    return changeSite(old, { customDomain });
  }),
  onlineWrite("post", "/website-pages/:id/publish", PUBLISH, ({ viewer, staffId, id, now }) => {
    const old = ownPage(viewer, id);
    if (old.status !== "draft") throw new ApiFailure("conflict");
    const before = pageAt(old, "published");
    const row = validPage({
      ...old,
      status: "published",
      publishedAt: now,
      publishedByStaffProfileId: staffId,
      updatedAt: now,
    });
    return {
      row,
      targetType: "websitePage",
      fields: ["status", "publishedAt", "publishedByStaffProfileId"],
      apply: () => {
        if (before) savePage({ ...before, ...UNPUBLISHED, status: "archived", updatedAt: now });
        savePage(row);
      },
    };
  }),
  onlineWrite("post", "/website-pages/:id/archive", PUBLISH, ({ viewer, id, now }) => {
    const old = ownPage(viewer, id);
    const site = ownRow(mockDb.websites, viewer, old.siteId);
    // An online site keeps its start page; take the site offline first.
    const start = old.path === "/" && old.locale === site.defaultLocale;
    if (old.status !== "published" || (start && site.status === "published")) {
      throw new ApiFailure("conflict");
    }
    const row = validPage({ ...old, ...UNPUBLISHED, status: "archived", updatedAt: now });
    return {
      row,
      targetType: "websitePage",
      fields: ["status", "publishedAt", "publishedByStaffProfileId"],
      apply: () => savePage(row),
    };
  }),
  onlineWrite("post", "/website-page-drafts/:id/decision", MANAGE, (ctx) => {
    const { viewer, staffId, id, now } = ctx;
    const body = ctx.input(Website.PageDraftDecisionInputSchema);
    const old = ownRow(mockDb.websitePageDrafts, viewer, id);
    if (old.decision !== "pending") throw new ApiFailure("conflict");
    const page = body.decision === "accepted" ? acceptedPage(old, body.path, now) : null;
    const row = Website.PageDraftSuggestionSchema.parse({
      ...old,
      pageId: page?.id ?? old.pageId,
      decision: body.decision,
      decidedByStaffProfileId: staffId,
      decidedAt: now,
    });
    return {
      row,
      targetType: "websitePageDraft",
      fields: ["decision", "decidedByStaffProfileId", "decidedAt", ...(page ? ["pageId"] : [])],
      apply: () => {
        mockDb.websitePageDrafts = replaceRow(mockDb.websitePageDrafts, row);
        if (page) savePage(page);
      },
    };
  }),
];
