import { Website } from "@nexus/contracts";
import { queryKeys, type KeyScope } from "../keys";
import { useOnlineWrite } from "./online-write";

/** M78 publishing, the site's state and address, and decisions on AI drafts (NEX-768, D273): online only. */
const sites = (s: KeyScope) => queryKeys.m78.sites(s, null).slice(0, -1);
const pages = (s: KeyScope) => queryKeys.m78.pages(s, null).slice(0, -1);
const drafts = (s: KeyScope) => queryKeys.m78.drafts(s, null).slice(0, -1);
const at = (list: string, id: string, step: string) => `/${list}/${encodeURIComponent(id)}/${step}`;

export const useSetSiteStatus = () =>
  useOnlineWrite(
    "POST",
    ({ id, input }: { readonly id: string; readonly input: Website.SiteStatusInput }) => ({
      path: at("websites", id, "status"),
      body: input,
    }),
    Website.SiteSchema,
    [sites],
  );

export const useSetSiteDomain = () =>
  useOnlineWrite(
    "PATCH",
    ({ id, input }: { readonly id: string; readonly input: Website.SiteDomainInput }) => ({
      path: at("websites", id, "domain"),
      body: input,
    }),
    Website.SiteSchema,
    [sites],
  );

/** Puts a draft in the place of the published page. */
export const usePublishPage = () =>
  useOnlineWrite(
    "POST",
    (id: string) => ({ path: at("website-pages", id, "publish") }),
    Website.PageSchema,
    [pages],
  );

export const useTakeDownPage = () =>
  useOnlineWrite(
    "POST",
    (id: string) => ({ path: at("website-pages", id, "archive") }),
    Website.PageSchema,
    [pages],
  );

/** Accepting makes or changes a draft page; it publishes nothing. */
export const useDecidePageDraft = () =>
  useOnlineWrite(
    "POST",
    ({ id, input }: { readonly id: string; readonly input: Website.PageDraftDecisionInput }) => ({
      path: at("website-page-drafts", id, "decision"),
      body: input,
    }),
    Website.PageDraftSuggestionSchema,
    [drafts, pages],
  );
