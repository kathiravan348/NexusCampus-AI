import {
  formatDateTime,
  formatMoney,
  formatNumber,
  isKnownMessageKey,
  isPseudoLocale,
  SOURCE_LOCALE,
  useText,
  type Translate,
} from "@nexus/i18n";
import { useBankPaymentFiles, usePayRuns, useStatutoryFilings } from "@nexus/services";
import { Badge, EmptyState } from "@nexus/ui-core";
import { Pager, usePageState } from "../../app/Pager";
import { useRuntime } from "../../app/TenantRuntime";
import { readFailed } from "../m35/MasteryList";
import { camel, useCalendarDate } from "../m38/SupportPlanList";
import { PayrollQueryState } from "./MyPayslips";

const FILING_STATUS_TONE = {
  draft: "neutral",
  generated: "info",
  submitted: "info",
  accepted: "success",
  rejected: "danger",
} as const;

const BANK_FILE_STATUS_TONE = {
  generated: "info",
  downloaded: "info",
  confirmed_paid: "success",
  cancelled: "warning",
} as const;

function filingKindLabel(kind: string, t: Translate): string {
  const key = `m48.filingKind.${camel(kind)}`;
  return isKnownMessageKey(key) ? t(key) : kind;
}

function BankFilesSection() {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const safe = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const calendarDate = useCalendarDate();
  const dateTime = (instant: string) => formatDateTime(instant, { locale: safe, timeZone });

  const paging = usePageState();
  const bankFiles = useBankPaymentFiles({ page: paging.page, pageSize: paging.pageSize });
  const payRuns = usePayRuns();
  const runsById = new Map((payRuns.data?.items ?? []).map((run) => [run.id, run]));

  const rows = bankFiles.data?.items ?? [];

  return (
    <section className="space-y-3" aria-labelledby="m48-bank-files-title">
      <h2 id="m48-bank-files-title" className="text-section-title font-semibold text-text-primary">
        {t("m48.bankFiles.title")}
      </h2>
      {!bankFiles.data || readFailed(bankFiles) ? (
        <PayrollQueryState query={bankFiles} />
      ) : rows.length === 0 ? (
        <EmptyState title={t("m48.bankFiles.empty")} />
      ) : (
        <ul aria-label={t("m48.bankFiles.label")} className="space-y-3">
          {rows.map((file) => {
            const run = runsById.get(file.payRunId);
            const heading = run
              ? t("m48.period.range", {
                  start: calendarDate(run.periodStart),
                  end: calendarDate(run.periodEnd),
                })
              : t("m48.bankFiles.unknownRun");
            return (
              <li
                key={file.id}
                className="min-w-0 space-y-1.5 rounded-lg border border-border-default bg-bg-surface p-4"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="break-words font-semibold text-text-primary">{heading}</h3>
                  <Badge tone="neutral">{t(`m48.bankFormat.${camel(file.format)}`)}</Badge>
                  <Badge tone={BANK_FILE_STATUS_TONE[file.status]}>
                    {t(`m48.bankStatus.${camel(file.status)}`)}
                  </Badge>
                </div>
                <p className="text-body-sm font-medium tabular-nums text-text-primary">
                  {t("m48.bankFiles.summary", {
                    count: file.lineCount,
                    formatted: formatNumber(file.lineCount, safe),
                    total: formatMoney(file.totalAmount, file.currency, safe),
                  })}
                </p>
                <p className="text-body-sm text-text-secondary">
                  {t("m48.bankFiles.createdAt", { date: dateTime(file.createdAt) })}
                </p>
                {file.downloadedAt !== null && (
                  <p className="text-body-sm text-text-secondary">
                    {t("m48.bankFiles.downloadedAt", { date: dateTime(file.downloadedAt) })}
                  </p>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <Pager state={paging} data={bankFiles.data} loading={bankFiles.isFetching} />
    </section>
  );
}

export interface PayrollOutputsTabProps {
  readonly canReadPayroll: boolean;
}

/** Statutory payroll filings and bank payment file metadata only (no contents or account numbers). */
export function PayrollOutputsTab({ canReadPayroll }: PayrollOutputsTabProps) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const safe = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const calendarDate = useCalendarDate();
  const dateTime = (instant: string) => formatDateTime(instant, { locale: safe, timeZone });

  const paging = usePageState();
  const filings = useStatutoryFilings({ page: paging.page, pageSize: paging.pageSize });
  const rows = filings.data?.items ?? [];

  return (
    <div className="min-w-0 space-y-6">
      <section className="space-y-3" aria-labelledby="m48-filings-title">
        <h2 id="m48-filings-title" className="text-section-title font-semibold text-text-primary">
          {t("m48.filings.title")}
        </h2>
        {!filings.data || readFailed(filings) ? (
          <PayrollQueryState query={filings} />
        ) : rows.length === 0 ? (
          <EmptyState title={t("m48.filings.empty")} />
        ) : (
          <ul aria-label={t("m48.filings.label")} className="space-y-3">
            {rows.map((filing) => (
              <li
                key={filing.id}
                className="min-w-0 space-y-1.5 rounded-lg border border-border-default bg-bg-surface p-4"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="break-words font-semibold text-text-primary">
                    {filingKindLabel(filing.kind, t)}
                  </h3>
                  <Badge tone={FILING_STATUS_TONE[filing.status]}>
                    {t(`m48.filingStatus.${camel(filing.status)}`)}
                  </Badge>
                </div>
                <p className="text-body-sm text-text-secondary">
                  {t("m48.filings.period", {
                    period: t("m48.period.range", {
                      start: calendarDate(filing.periodStart),
                      end: calendarDate(filing.periodEnd),
                    }),
                  })}{" "}
                  · {t("m48.filings.country", { country: filing.countryCode })}
                </p>
                <p className="text-body-sm text-text-secondary">
                  {t("m48.filings.createdAt", { date: dateTime(filing.createdAt) })}
                </p>
                {filing.submittedAt !== null && (
                  <p className="text-body-sm text-text-secondary">
                    {t("m48.filings.submittedAt", { date: dateTime(filing.submittedAt) })}
                  </p>
                )}
                {filing.externalReference !== null && (
                  <p className="break-words text-body-sm text-text-secondary">
                    {t("m48.filings.reference", { reference: filing.externalReference })}
                  </p>
                )}
                {filing.rejectionNote !== null && (
                  <p className="break-words text-body-sm text-text-primary">
                    {t("m48.filings.rejectionNote", { note: filing.rejectionNote })}
                  </p>
                )}
              </li>
            ))}
          </ul>
        )}
        <Pager state={paging} data={filings.data} loading={filings.isFetching} />
      </section>
      {canReadPayroll && <BankFilesSection />}
    </div>
  );
}
