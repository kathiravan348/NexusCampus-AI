import { PAGE_SIZE_MAX, Website, pageSchema } from "@nexus/contracts";
import { queryKeys } from "../keys";
import { NO_PERSIST, useScopedQuery } from "../query";

/** M78 website builder (NEX-759): online only, so nothing here is kept on the device. */
const all = { pageSize: PAGE_SIZE_MAX };
const SitePage = pageSchema(Website.SiteSchema);
const WebPagePage = pageSchema(Website.PageSchema);
const DraftPage = pageSchema(Website.PageDraftSuggestionSchema);

export function useWebsites(filters: { readonly status?: Website.Site["status"] } = {}) {
  return useScopedQuery(
    (s) => queryKeys.m78.sites(s, filters),
    (c, signal) => c.get("/websites", SitePage, { ...all, ...filters }, { signal }),
    true,
    NO_PERSIST,
  );
}

export function useWebsitePages(
  filters: {
    readonly siteId?: string;
    readonly status?: Website.Page["status"];
    readonly locale?: Website.Page["locale"];
  } = {},
) {
  return useScopedQuery(
    (s) => queryKeys.m78.pages(s, filters),
    (c, signal) => c.get("/website-pages", WebPagePage, { ...all, ...filters }, { signal }),
    true,
    NO_PERSIST,
  );
}

export function useWebsitePageDrafts(
  filters: {
    readonly siteId?: string;
    readonly decision?: Website.PageDraftSuggestion["decision"];
  } = {},
) {
  return useScopedQuery(
    (s) => queryKeys.m78.drafts(s, filters),
    (c, signal) => c.get("/website-page-drafts", DraftPage, { ...all, ...filters }, { signal }),
    true,
    NO_PERSIST,
  );
}
