import {
  formatDateTime,
  isPseudoLocale,
  SOURCE_LOCALE,
  useText,
  type MessageKey,
} from "@nexus/i18n";
import { ApiRequestError, useMe, useMediaFileLink, useMediaItems } from "@nexus/services";
import { Badge, Button, EmptyState } from "@nexus/ui-core";
import { useState } from "react";
import { useRuntime } from "../../app/TenantRuntime";
import { readFailed } from "../m35/MasteryList";
import { camel } from "../m38/SupportPlanList";
import { MediaUploadForm } from "./MediaUploadForm";

const TONE = { cleared: "success", blocked: "danger", pending: "warning" } as const;

export function useOpenMediaFile() {
  const t = useText();
  const link = useMediaFileLink();
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [failure, setFailure] = useState<{ id: string; key: MessageKey } | null>(null);

  async function open(id: string) {
    if (pendingId !== null) return;
    setPendingId(id);
    setFailure(null);
    try {
      const { url } = await link.mutateAsync(id);
      window.open(url, "_blank", "noopener,noreferrer");
    } catch (error) {
      setFailure({
        id,
        key:
          error instanceof ApiRequestError && error.status === 404
            ? "m91.file.unavailable"
            : "common.error",
      });
    } finally {
      link.reset();
      setPendingId(null);
    }
  }

  return {
    open,
    pendingId,
    errorFor: (id: string) => (failure?.id === id ? t(failure.key) : null),
  };
}

/** Staff media library: consent state and visibility as text; tagged learners counted, never named. */
export function MediaLibrary() {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const safe = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const media = useMediaItems();
  const me = useMe();
  const file = useOpenMediaFile();

  return (
    <div className="min-w-0 space-y-4 pt-4">
      {me.data?.permissions.includes("m91.media.manage") && <MediaUploadForm />}
      {readFailed(media) ? (
        <EmptyState
          tone="error"
          title={t("m91.media.error")}
          action={<Button onClick={() => void media.refetch()}>{t("common.retry")}</Button>}
        />
      ) : !media.data ? (
        <p role="status">{t("common.loading")}</p>
      ) : media.data.items.length === 0 ? (
        <EmptyState title={t("m91.media.empty")} />
      ) : (
        <ul aria-label={t("m91.media.label")} className="space-y-3">
          {media.data.items.map((item) => {
            const error = file.errorFor(item.id);
            return (
              <li
                key={item.id}
                className="space-y-1 rounded-lg border border-border-default bg-bg-surface p-4"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className="break-all font-semibold text-text-primary">{item.fileName}</span>
                  <Badge tone={TONE[item.consentState]}>
                    {t(`m91.consentState.${item.consentState}`)}
                  </Badge>
                  {item.status === "archived" && (
                    <Badge tone="neutral">{t("m91.media.archived")}</Badge>
                  )}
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
                <Button
                  variant="secondary"
                  loading={file.pendingId === item.id}
                  disabled={file.pendingId !== null}
                  onClick={() => void file.open(item.id)}
                >
                  {t("m91.file.open")}
                </Button>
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
    </div>
  );
}
