import {
  PortfolioExportRequestSchema,
  type PortfolioExport,
  type PortfolioExportRequest,
  type PortfolioExportStatus,
} from "@nexus/contracts";
import {
  formatDateTime,
  isPseudoLocale,
  SOURCE_LOCALE,
  useText,
  type MessageKey,
} from "@nexus/i18n";
import {
  ApiRequestError,
  usePortfolioExportFileLink,
  usePortfolioExports,
  useRequestPortfolioExport,
} from "@nexus/services";
import { Badge, Button, EmptyState, Select } from "@nexus/ui-core";
import { useId, useState, type FormEvent } from "react";
import { useOnline } from "../../app/RouteGuard";
import { useRuntime } from "../../app/TenantRuntime";
import { readFailed } from "../m35/MasteryList";

const EXPORT_FORMATS: readonly PortfolioExportRequest["format"][] = ["zip", "pdf"];
const STATUS_TONE: Record<PortfolioExportStatus, "success" | "danger" | "neutral"> = {
  ready: "success",
  failed: "danger",
  queued: "neutral",
  expired: "neutral",
};
const card = "space-y-1 rounded-lg border border-border-default bg-bg-surface p-4";

function isExportExpired(item: PortfolioExport, nowMs: number): boolean {
  return (
    item.status === "expired" ||
    (item.status === "ready" && item.expiresAt !== null && Date.parse(item.expiresAt) <= nowMs)
  );
}

function canDownloadExport(item: PortfolioExport, nowMs: number): boolean {
  return item.status === "ready" && item.expiresAt !== null && Date.parse(item.expiresAt) > nowMs;
}

function useDownloadPortfolioExport(online: boolean) {
  const t = useText();
  const link = usePortfolioExportFileLink();
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [failure, setFailure] = useState<{ id: string; key: MessageKey } | null>(null);

  async function open(id: string) {
    if (!online || pendingId !== null) return;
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

/** Portfolio export requests and short-lived signed downloads (online only, D127, D129). */
export function PortfolioExports({ portfolioId }: { readonly portfolioId: string }) {
  const t = useText();
  const online = useOnline();
  const { locale, timeZone } = useRuntime();
  const safe = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const when = (value: string) => formatDateTime(value, { locale: safe, timeZone });
  const headingId = useId();
  const exportsQuery = usePortfolioExports(portfolioId);
  const requestExport = useRequestPortfolioExport(portfolioId);
  const download = useDownloadPortfolioExport(online);
  const [format, setFormat] = useState<PortfolioExportRequest["format"]>("zip");
  const [requesting, setRequesting] = useState(false);
  const [requestError, setRequestError] = useState<MessageKey | null>(null);
  const requestBusy = requesting || requestExport.isPending;

  async function submitRequest(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!online || requestBusy) return;
    setRequesting(true);
    setRequestError(null);
    try {
      await requestExport.mutateAsync({ format });
    } catch (error) {
      if (
        error instanceof ApiRequestError &&
        error.status === 422 &&
        error.error.details?.some((detail) => detail.path === "portfolio")
      ) {
        setRequestError("m91.exports.tooManyFiles");
      } else {
        setRequestError("common.error");
      }
    } finally {
      requestExport.reset();
      setRequesting(false);
    }
  }

  const nowMs = Date.now();
  return (
    <section aria-labelledby={headingId} className="min-w-0 space-y-3">
      <h2 id={headingId} className="text-section-title font-semibold text-text-primary">
        {t("m91.exports.title")}
      </h2>
      <form
        aria-label={t("m91.exports.request")}
        className="min-w-0 space-y-3 rounded-lg border border-border-default bg-bg-surface p-4"
        onSubmit={(event) => void submitRequest(event)}
        noValidate
      >
        {!online && (
          <p role="status" className="text-body-sm text-text-secondary">
            {t("m91.exports.offline")}
          </p>
        )}
        {requestError && (
          <p role="alert" className="text-body-sm text-danger-text">
            {t(requestError)}
          </p>
        )}
        <fieldset disabled={!online || requestBusy} className="min-w-0 space-y-3">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <div className="min-w-0 flex-1">
              <Select
                label={t("m91.exports.format")}
                value={format}
                options={EXPORT_FORMATS.map((value) => ({
                  value,
                  label: t(`m91.exportFormat.${value}`),
                }))}
                onChange={(event) => {
                  setFormat(PortfolioExportRequestSchema.shape.format.parse(event.target.value));
                  setRequestError(null);
                }}
              />
            </div>
            <Button type="submit" loading={requestBusy} disabled={!online || requestBusy}>
              {t("m91.exports.request")}
            </Button>
          </div>
        </fieldset>
      </form>
      {readFailed(exportsQuery) ? (
        <EmptyState
          tone="error"
          title={t("m91.exports.error")}
          action={<Button onClick={() => void exportsQuery.refetch()}>{t("common.retry")}</Button>}
        />
      ) : !exportsQuery.data ? (
        <p role="status">{t("common.loading")}</p>
      ) : exportsQuery.data.items.length === 0 ? (
        <p className="text-body-sm text-text-secondary">{t("m91.exports.empty")}</p>
      ) : (
        <ul aria-label={t("m91.exports.title")} className="space-y-2">
          {exportsQuery.data.items.map((item) => {
            const expired = isExportExpired(item, nowMs);
            const displayStatus: PortfolioExportStatus = expired ? "expired" : item.status;
            const downloadable = canDownloadExport(item, nowMs);
            const downloadError = download.errorFor(item.id);
            return (
              <li key={item.id} className={card}>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-text-primary">
                    {t(`m91.exportFormat.${item.format}`)}
                  </span>
                  <Badge tone={STATUS_TONE[displayStatus]}>
                    {t(`m91.exportStatus.${displayStatus}`)}
                  </Badge>
                </div>
                <p className="text-body-sm text-text-secondary">
                  {t("m91.exports.requestedAt", { date: when(item.requestedAt) })}
                </p>
                {item.readyAt && (
                  <p className="text-body-sm text-text-secondary">
                    {t("m91.exports.readyAt", { date: when(item.readyAt) })}
                  </p>
                )}
                {item.expiresAt && (
                  <p className="text-body-sm text-text-secondary">
                    {t(expired ? "m91.exports.expiredAt" : "m91.exports.expires", {
                      date: when(item.expiresAt),
                    })}
                  </p>
                )}
                {item.format === "pdf" && item.status === "queued" && (
                  <p className="text-body-sm text-text-secondary">
                    {t("m91.exports.pdfUnavailable")}
                  </p>
                )}
                {item.status === "failed" && (
                  <p className="text-body-sm text-danger-text">{t("m91.exports.failedMessage")}</p>
                )}
                {downloadable && (
                  <Button
                    variant="secondary"
                    loading={download.pendingId === item.id}
                    disabled={!online || download.pendingId !== null}
                    onClick={() => void download.open(item.id)}
                  >
                    {t("m91.exports.download")}
                  </Button>
                )}
                {downloadError && (
                  <p role="alert" className="text-body-sm text-danger-text">
                    {downloadError}
                  </p>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
