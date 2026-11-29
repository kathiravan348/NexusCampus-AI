import { formatNumber, isPseudoLocale, SOURCE_LOCALE, useText } from "@nexus/i18n";
import { ApiRequestError, useLiveSummary, usePublishLiveSummary } from "@nexus/services";
import { Badge, Button } from "@nexus/ui-core";
import { useState } from "react";
import { useOnline } from "../../app/RouteGuard";
import { useRuntime } from "../../app/TenantRuntime";
import { LoadState, readFailed } from "../m35/MasteryList";

export function LiveSummaryPanel({
  sessionId,
  staff,
  canPublish,
}: {
  sessionId: string;
  staff: boolean;
  canPublish: boolean;
}) {
  const t = useText();
  const runtime = useRuntime();
  const locale = isPseudoLocale(runtime.locale) ? SOURCE_LOCALE : runtime.locale;
  const online = useOnline();
  const query = useLiveSummary(sessionId);
  const publish = usePublishLiveSummary();
  const [conflict, setConflict] = useState<"disabled" | "published" | null>(null);
  const summary = query.data;
  if (
    (query.error instanceof ApiRequestError && query.error.status === 404) ||
    (summary?.status === "draft" && !staff)
  )
    return <p role="status">{t("m36.summary.empty")}</p>;
  if (!summary || readFailed(query))
    return <LoadState {...(query.isError && { retry: query.refetch })} />;
  function timestamp(seconds: number) {
    const digits = (value: number) =>
      formatNumber(value, locale, { minimumIntegerDigits: 2, useGrouping: false });
    return digits(Math.floor(seconds / 60)) + ":" + digits(seconds % 60);
  }
  return (
    <section className="min-w-0 space-y-2 rounded-md border border-border-default p-3">
      <h3 className="font-semibold">{t("m36.summary.heading")}</h3>
      <div className="flex flex-wrap gap-2">
        <Badge tone="info">{t("m36.summary.ai")}</Badge>
        <Badge tone="neutral">
          {t(summary.status === "draft" ? "m36.summary.draft" : "m36.summary.published")}
        </Badge>
      </div>
      <p>{t("m36.summary.source")}</p>
      <div lang={summary.language} className="space-y-2 break-words">
        <p className="whitespace-pre-wrap">{summary.summary}</p>
        {summary.chapters.length > 0 && (
          <ol className="space-y-1">
            {summary.chapters.map((c) => (
              <li key={c.startSeconds}>
                <bdi>{timestamp(c.startSeconds)}</bdi> {c.title}
              </li>
            ))}
          </ol>
        )}
      </div>
      {staff && canPublish && summary.status === "draft" && (
        <>
          <Button
            disabled={!online || publish.isPending}
            onClick={() => {
              setConflict(null);
              publish.mutate(
                { sessionId },
                {
                  onError: async (error) => {
                    if (error instanceof ApiRequestError && error.status === 409) {
                      const fresh = await query.refetch();
                      if (fresh.isSuccess)
                        setConflict(fresh.data.status === "published" ? "published" : "disabled");
                    }
                  },
                },
              );
            }}
          >
            {t("m36.summary.publish")}
          </Button>
          {!online && <p role="status">{t("m36.summary.offline")}</p>}
        </>
      )}
      {conflict ? (
        <p role="status">
          {t(conflict === "disabled" ? "m36.summary.disabled" : "m36.summary.already")}
        </p>
      ) : (
        publish.isError &&
        !(publish.error instanceof ApiRequestError && publish.error.status === 409) && (
          <p role="alert">{t("common.error")}</p>
        )
      )}
    </section>
  );
}
