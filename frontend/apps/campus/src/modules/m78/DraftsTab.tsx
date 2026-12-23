import type { Website } from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import { useWebsitePageDrafts, useWebsitePages } from "@nexus/services";
import { Badge, EmptyState } from "@nexus/ui-core";
import { TimeQueryState } from "../m49/StaffPicker";
import { Blocks, SearchText } from "./Blocks";
import { DraftActions } from "./DraftActions";
import { card, MoreRows, useLanguageName } from "./shared";

const TARGET_KEY = {
  page: "m78.target.page",
  block_copy: "m78.target.blockCopy",
  seo: "m78.target.seo",
} as const satisfies Readonly<Record<Website.PageDraftSuggestion["target"], string>>;

/** Texts the AI suggests from public content only. A person decides and publishes (D216 rule 2). */
export function DraftsTab() {
  const t = useText();
  const languageName = useLanguageName();
  const query = useWebsitePageDrafts();
  const pages = useWebsitePages();
  const rows = query.data?.items;
  return (
    <section className="space-y-4">
      <h2 className="text-section-title font-semibold">{t("m78.tab.drafts")}</h2>
      <p className="text-text-secondary">{t("m78.draft.intro")}</p>
      {!rows ? (
        <TimeQueryState query={query} />
      ) : rows.length === 0 ? (
        <EmptyState title={t("m78.draft.empty")} />
      ) : (
        <>
          <ul aria-label={t("m78.tab.drafts")} className="space-y-3">
            {rows.map((row) => {
              const page = pages.data?.items.find((item) => item.id === row.pageId);
              return (
                <li key={row.id} className={card}>
                  <div className="flex flex-wrap gap-2">
                    <Badge tone="info">{t("m78.draft.aiLabel")}</Badge>
                    <Badge>{t(`m78.decision.${row.decision}`)}</Badge>
                  </div>
                  <h3 className="font-semibold text-text-primary">{t(TARGET_KEY[row.target])}</h3>
                  <p className="text-body-sm text-text-secondary">
                    {languageName(row.locale)}
                    {page && (
                      <>
                        {" · "}
                        <span lang={page.locale}>{page.title}</span>
                      </>
                    )}
                  </p>
                  {row.proposedTitle !== null && (
                    <p lang={row.locale} className="font-semibold">
                      {row.proposedTitle}
                    </p>
                  )}
                  {row.proposedBlocks.length > 0 && (
                    <Blocks blocks={row.proposedBlocks} locale={row.locale} />
                  )}
                  {row.proposedSeo && <SearchText seo={row.proposedSeo} locale={row.locale} />}
                  <p>{t("m78.draft.why")}</p>
                  <ul className="list-disc ps-5">
                    {row.reasons.map((reason) => (
                      <li key={reason}>{reason}</li>
                    ))}
                  </ul>
                  <DraftActions row={row} />
                </li>
              );
            })}
          </ul>
          {query.data && <MoreRows page={query.data} />}
        </>
      )}
    </section>
  );
}
