import { formatDateTime, isPseudoLocale, SOURCE_LOCALE, useText } from "@nexus/i18n";
import { useMediaItems } from "@nexus/services";
import { Badge, Button, EmptyState } from "@nexus/ui-core";
import { useRuntime } from "../../app/TenantRuntime";
import { readFailed } from "../m35/MasteryList";
import { camel } from "../m38/SupportPlanList";

const TONE = { cleared: "success", blocked: "danger", pending: "warning" } as const;

/** Staff media library: consent state and visibility as text; tagged learners counted, never named. */
export function MediaLibrary() {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const safe = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const media = useMediaItems();

  if (readFailed(media))
    return (
      <EmptyState
        tone="error"
        title={t("m91.media.error")}
        action={<Button onClick={() => void media.refetch()}>{t("common.retry")}</Button>}
      />
    );
  if (!media.data) return <p role="status">{t("common.loading")}</p>;
  if (media.data.items.length === 0) return <EmptyState title={t("m91.media.empty")} />;

  return (
    <ul aria-label={t("m91.media.label")} className="space-y-3 pt-4">
      {media.data.items.map((item) => (
        <li
          key={item.id}
          className="space-y-1 rounded-lg border border-border-default bg-bg-surface p-4"
        >
          <div className="flex flex-wrap items-center gap-2">
            <span className="break-all font-semibold text-text-primary">{item.fileName}</span>
            <Badge tone={TONE[item.consentState]}>
              {t(`m91.consentState.${item.consentState}`)}
            </Badge>
            {item.status === "archived" && <Badge tone="neutral">{t("m91.media.archived")}</Badge>}
          </div>
          <p className="text-body-sm text-text-secondary">
            {t("m91.media.meta", {
              kind: t(`m91.mediaKind.${item.kind}`),
              date: formatDateTime(item.capturedAt, { locale: safe, timeZone }),
            })}
          </p>
          <p className="text-body-sm text-text-secondary">
            {t(`m91.visibility.${camel(item.visibility)}`)}
          </p>
          <p className="text-body-sm text-text-secondary">
            {t("m91.media.tagged", { count: item.taggedLearnerIds.length })}
          </p>
          {item.caption && (
            <p className="break-words text-body text-text-primary">{item.caption}</p>
          )}
          {item.aiCaption && (
            <p className="break-words text-body text-text-primary">
              <Badge tone="neutral" className="me-2">
                {t("m91.media.aiCaption")}
              </Badge>
              {item.aiCaption.text}
            </p>
          )}
        </li>
      ))}
    </ul>
  );
}
