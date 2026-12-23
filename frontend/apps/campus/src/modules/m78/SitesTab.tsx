import type { Website } from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import { DATA_MODE, useWebsitePages, useWebsites } from "@nexus/services";
import { Badge, EmptyState } from "@nexus/ui-core";
import { TimeQueryState } from "../m49/StaffPicker";
import { Blocks, SearchText } from "./Blocks";
import { NewPage } from "./NewPage";
import { PageActions } from "./PageActions";
import { EditPage } from "./PageEditor";
import { SiteActions } from "./SiteActions";
import { card, KIND_KEY, MoreRows, useFormats, useLanguageName } from "./shared";

const SITE = {
  draft: { key: "m78.siteStatus.draft", tone: "neutral" },
  published: { key: "m78.siteStatus.published", tone: "success" },
  offline: { key: "m78.siteStatus.offline", tone: "warning" },
} as const satisfies Readonly<Record<Website.Site["status"], object>>;

const PAGE = {
  draft: { key: "m78.pageStatus.draft", tone: "neutral" },
  published: { key: "m78.pageStatus.published", tone: "success" },
  archived: { key: "m78.pageStatus.archived", tone: "neutral" },
} as const satisfies Readonly<Record<Website.Page["status"], object>>;

/** Each website with its pages. The API leaves out what this person may not see yet (D243). */
export function SitesTab() {
  const t = useText();
  const sites = useWebsites();
  const pages = useWebsitePages();
  const waiting = [sites, pages].find((query) => !query.data);
  const rows = sites.data?.items ?? [];
  return (
    <section className="space-y-4">
      <h2 className="text-section-title font-semibold">{t("m78.tab.sites")}</h2>
      {waiting ? (
        <TimeQueryState query={waiting} />
      ) : rows.length === 0 ? (
        <EmptyState title={t("m78.site.empty")} />
      ) : (
        <>
          <ul aria-label={t("m78.tab.sites")} className="space-y-3">
            {rows.map((site) => (
              <SiteCard
                key={site.id}
                site={site}
                pages={pages.data?.items.filter((page) => page.siteId === site.id) ?? []}
              />
            ))}
          </ul>
          {sites.data && <MoreRows page={sites.data} />}
          {pages.data && <MoreRows page={pages.data} />}
        </>
      )}
    </section>
  );
}

function SiteCard({
  site,
  pages,
}: {
  readonly site: Website.Site;
  readonly pages: readonly Website.Page[];
}) {
  const t = useText();
  const { time } = useFormats();
  const languageName = useLanguageName();
  return (
    <li className={card}>
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="font-semibold text-text-primary">{site.name}</h3>
        <Badge tone={SITE[site.status].tone}>{t(SITE[site.status].key)}</Badge>
      </div>
      {site.customDomain !== null && <p>{t("m78.site.address", { address: site.customDomain })}</p>}
      <p className="text-body-sm text-text-secondary">
        {t("m78.site.languages", { languages: site.locales.map(languageName).join(" · ") })}
      </p>
      {site.publishedAt !== null && (
        <p className="text-body-sm text-text-secondary">
          {t("m78.site.publishedAt", { time: time(site.publishedAt) })}
        </p>
      )}
      {DATA_MODE !== "mock" && site.status === "published" && (
        <a
          className="inline-flex min-h-11 items-center text-brand-primary-text underline"
          href={`/site/${encodeURIComponent(site.id)}/`}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={t("m78.site.visitLabel", { name: site.name })}
        >
          {t("m78.site.visit")}
        </a>
      )}
      <SiteActions site={site} pages={pages} />
      <h4 className="font-semibold">{t("m78.site.pages")}</h4>
      <NewPage site={site} />
      {pages.length === 0 ? (
        <p>{t("m78.site.noPages")}</p>
      ) : (
        <ul aria-label={t("m78.site.pagesOf", { name: site.name })} className="space-y-2">
          {pages.map((page) => (
            <li key={page.id}>
              <PageRow
                page={page}
                language={languageName(page.locale)}
                hasDraft={pages.some(
                  (other) =>
                    other.id !== page.id &&
                    other.status === "draft" &&
                    other.locale === page.locale &&
                    other.path === page.path,
                )}
              />
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

function PageRow({
  page,
  language,
  hasDraft,
}: {
  readonly page: Website.Page;
  readonly language: string;
  readonly hasDraft: boolean;
}) {
  const t = useText();
  const { time, number } = useFormats();
  return (
    <details className="rounded-md border border-border-default bg-bg-raised p-3">
      <summary className="ms-5 min-h-11 cursor-pointer list-outside">
        <span className="flex flex-wrap items-center gap-2">
          <span lang={page.locale} className="font-semibold">
            {page.title}
          </span>
          <Badge tone={PAGE[page.status].tone}>{t(PAGE[page.status].key)}</Badge>
          <span className="text-body-sm text-text-secondary">
            {language} · {t(KIND_KEY[page.kind])}
          </span>
        </span>
      </summary>
      <div className="mt-3 space-y-3">
        <p className="text-body-sm text-text-secondary">
          <code className="break-all">{page.path}</code>{" "}
          {t("m78.pageRow.version", {
            version: number(page.version),
            time: time(page.updatedAt),
          })}
        </p>
        <Blocks blocks={page.blocks} locale={page.locale} />
        <SearchText seo={page.seo} locale={page.locale} />
        <EditPage page={page} hasDraft={hasDraft} />
        <PageActions page={page} />
      </div>
    </details>
  );
}
