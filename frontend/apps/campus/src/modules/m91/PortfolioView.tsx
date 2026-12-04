import { formatDate, formatDateTime, isPseudoLocale, SOURCE_LOCALE, useText } from "@nexus/i18n";
import { usePortfolioEntries, usePortfolioExports, usePortfolios } from "@nexus/services";
import { Badge, Button, EmptyState, Select } from "@nexus/ui-core";
import { useState } from "react";
import { useRuntime } from "../../app/TenantRuntime";
import { readFailed } from "../m35/MasteryList";
import { camel, usePlanLearnerName } from "../m38/SupportPlanList";
import { useOpenMediaFile } from "./MediaLibrary";

const card = "space-y-1 rounded-lg border border-border-default bg-bg-surface p-4";

/** A learner's portfolio: entries newest first and its export files (read only). */
export function PortfolioView() {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const safe = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const when = (value: string) => formatDateTime(value, { locale: safe, timeZone });
  const name = usePlanLearnerName();
  const portfolios = usePortfolios();
  const [choice, setChoice] = useState("");
  const list = portfolios.data?.items ?? [];
  const selected = list.find((p) => p.id === choice) ?? list[0];
  const entries = usePortfolioEntries(selected?.id ?? null);
  const exportsQuery = usePortfolioExports(selected?.id ?? null);
  const file = useOpenMediaFile();

  if (readFailed(portfolios))
    return (
      <EmptyState
        tone="error"
        title={t("m91.portfolio.error")}
        action={<Button onClick={() => void portfolios.refetch()}>{t("common.retry")}</Button>}
      />
    );
  if (!portfolios.data) return <p role="status">{t("common.loading")}</p>;
  if (!selected) return <EmptyState title={t("m91.portfolio.empty")} />;

  const rows = [...(entries.data?.items ?? [])].sort(
    (a, b) => Date.parse(b.addedAt) - Date.parse(a.addedAt),
  );
  return (
    <div className="space-y-4 pt-4">
      <Select
        label={t("m91.portfolio.choose")}
        value={selected.id}
        options={list.map((p, i) => ({
          value: p.id,
          label: t("m91.portfolio.option", { learner: name(p.learnerId, i), title: p.title }),
        }))}
        onChange={(e) => setChoice(e.target.value)}
      />
      <section aria-labelledby="m91-entries" className="space-y-3">
        <h2 id="m91-entries" className="text-section-title font-semibold text-text-primary">
          {t("m91.entries.title")}
        </h2>
        {readFailed(entries) ? (
          <EmptyState tone="error" title={t("m91.portfolio.error")} />
        ) : !entries.data ? (
          <p role="status">{t("common.loading")}</p>
        ) : rows.length === 0 ? (
          <EmptyState title={t("m91.entries.empty")} />
        ) : (
          <ul aria-label={t("m91.entries.title")} className="space-y-3">
            {rows.map((entry) => {
              const mediaId = entry.kind === "media" ? entry.refId : null;
              const error = mediaId ? file.errorFor(mediaId) : null;
              return (
                <li key={entry.id} className={card}>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-text-primary">
                      {t(`m91.entryKind.${camel(entry.kind)}`)}
                    </span>
                    <span className="text-body-sm text-text-secondary">{when(entry.addedAt)}</span>
                  </div>
                  <p className="text-body-sm text-text-secondary">
                    {t("m91.entries.addedBy", { role: t(`m91.addedBy.${entry.addedByRole}`) })}
                  </p>
                  {entry.outcomeIds.length > 0 && (
                    <p className="text-body-sm text-text-secondary">
                      {t("m91.entries.outcomes", { count: entry.outcomeIds.length })}
                    </p>
                  )}
                  {entry.reflection && (
                    <p className="break-words text-body text-text-primary">{entry.reflection}</p>
                  )}
                  {mediaId && (
                    <Button
                      variant="secondary"
                      loading={file.pendingId === mediaId}
                      disabled={file.pendingId !== null}
                      onClick={() => void file.open(mediaId)}
                    >
                      {t("m91.file.open")}
                    </Button>
                  )}
                  {error && (
                    <p role="alert" className="text-body-sm text-danger-text">
                      {error}
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>
      <section aria-labelledby="m91-exports" className="space-y-3">
        <h2 id="m91-exports" className="text-section-title font-semibold text-text-primary">
          {t("m91.exports.title")}
        </h2>
        {!exportsQuery.data || exportsQuery.data.items.length === 0 ? (
          <p className="text-body-sm text-text-secondary">{t("m91.exports.empty")}</p>
        ) : (
          <ul className="space-y-2">
            {exportsQuery.data.items.map((file) => (
              <li key={file.id} className={card}>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-text-primary">
                    {t(`m91.exportFormat.${file.format}`)}
                  </span>
                  <Badge tone={file.status === "ready" ? "success" : "neutral"}>
                    {t(`m91.exportStatus.${file.status}`)}
                  </Badge>
                </div>
                {file.expiresAt && (
                  <p className="text-body-sm text-text-secondary">
                    {t("m91.exports.expires", {
                      date: formatDate(file.expiresAt, { locale: safe, timeZone }),
                    })}
                  </p>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
