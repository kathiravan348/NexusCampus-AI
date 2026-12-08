import {
  formatDateTime,
  formatMoney,
  formatNumber,
  isPseudoLocale,
  SOURCE_LOCALE,
  useText,
  type MessageKey,
} from "@nexus/i18n";
import {
  useAidAwards,
  useAidDisbursements,
  useAidProgrammes,
  useAidRenewalChecks,
  useAidSponsorReports,
  useLearners,
  usePeople,
  type useAidSponsors,
} from "@nexus/services";
import { Badge, EmptyState } from "@nexus/ui-core";
import type { ComponentProps, ReactNode } from "react";
import { useRuntime } from "../../app/TenantRuntime";
import { camel, useCalendarDate } from "../m38/SupportPlanList";
import { TimeQueryState } from "../m49/StaffPicker";

const card = "min-w-0 space-y-2 break-words rounded-lg border border-border-default p-3";

function AwardRecords({
  title,
  query,
  rows,
}: {
  readonly title: MessageKey;
  readonly query: ComponentProps<typeof TimeQueryState>["query"];
  readonly rows: readonly ReactNode[] | undefined;
}) {
  const t = useText();
  return (
    <section className="space-y-3">
      <h2 className="text-section-title font-semibold">{t(title)}</h2>
      {!rows ? (
        <TimeQueryState query={query} />
      ) : rows.length === 0 ? (
        <EmptyState title={t("common.empty")} />
      ) : (
        <ul aria-label={t(title)} className="space-y-2">
          {rows}
        </ul>
      )}
    </section>
  );
}

export function Sponsors({ sponsors }: { readonly sponsors: ReturnType<typeof useAidSponsors> }) {
  const t = useText();
  return (
    <AwardRecords
      title="m87.sponsors.title"
      query={sponsors}
      rows={sponsors.data?.items.map((row) => (
        <li key={row.id} className={card}>
          <h3 className="font-semibold">{row.name}</h3>
          <Badge>{t(`m87.sponsors.kind.${camel(row.kind)}`)}</Badge>
        </li>
      ))}
    />
  );
}

export function AwardsTab({ sponsors }: { readonly sponsors?: ReturnType<typeof useAidSponsors> }) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const date = useCalendarDate();
  const time = (value: string) => formatDateTime(value, { locale: safeLocale, timeZone });
  const amount = (minor: number, currency: string) => formatMoney(minor, currency, safeLocale);
  const programmes = useAidProgrammes();
  const awards = useAidAwards();
  const renewals = useAidRenewalChecks();
  const disbursements = useAidDisbursements();
  const reports = useAidSponsorReports();
  const learners = useLearners();
  const people = usePeople();
  const names = new Map(
    people.data?.items.map((row) => [row.id, row.preferredName || row.legalName]),
  );
  const learnerNames = new Map(
    learners.data?.items.map((row) => [row.id, names.get(row.personId) ?? row.learnerNumber]),
  );
  const programmeNames = new Map(programmes.data?.items.map((row) => [row.id, row.name]));
  const sponsorNames = new Map(sponsors?.data?.items.map((row) => [row.id, row.name]));
  const awardsById = new Map(awards.data?.items.map((row) => [row.id, row]));
  const programmeName = (id: string | undefined) =>
    (id && programmeNames.get(id)) || t("m87.programme.unavailable");

  return (
    <div className="space-y-5">
      {sponsors && <Sponsors sponsors={sponsors} />}
      <AwardRecords
        title="m87.awards.title"
        query={awards}
        rows={awards.data?.items.map((row) => (
          <li key={row.id} className={card}>
            <h3 className="font-semibold">{programmeName(row.programmeId)}</h3>
            <p>{learnerNames.get(row.learnerId) ?? t("m87.apply.learner")}</p>
            <Badge>{t(`m87.awards.status.${camel(row.status)}`)}</Badge>
            <p>{amount(row.amount, row.currency)}</p>
            <p>{t("m87.awards.offeredAt", { date: time(row.offeredAt) })}</p>
          </li>
        ))}
      />
      <AwardRecords
        title="m87.renewals.title"
        query={renewals}
        rows={renewals.data?.items.map((row) => {
          const award = awardsById.get(row.awardId);
          return (
            <li key={row.id} className={card}>
              <h3 className="font-semibold">{programmeName(award?.programmeId)}</h3>
              {award && <p>{learnerNames.get(award.learnerId) ?? t("m87.apply.learner")}</p>}
              <Badge>{t(`m87.renewals.status.${camel(row.result)}`)}</Badge>
              {row.decidedAt && (
                <p>{t("m87.applications.decidedAt", { date: time(row.decidedAt) })}</p>
              )}
            </li>
          );
        })}
      />
      <AwardRecords
        title="m87.disbursements.title"
        query={disbursements}
        rows={disbursements.data?.items.map((row) => {
          const award = awardsById.get(row.awardId);
          return (
            <li key={row.id} className={card}>
              <h3 className="font-semibold">{programmeName(award?.programmeId)}</h3>
              {award && <p>{learnerNames.get(award.learnerId) ?? t("m87.apply.learner")}</p>}
              <Badge>{t(`m87.disbursements.status.${camel(row.status)}`)}</Badge>
              <p>{amount(row.amount, row.currency)}</p>
              <p>{t(`m87.disbursements.method.${camel(row.method)}`)}</p>
              <p>{t("m87.disbursements.scheduledOn", { date: date(row.scheduledOn) })}</p>
            </li>
          );
        })}
      />
      <AwardRecords
        title="m87.reports.title"
        query={reports}
        rows={reports.data?.items.map((row) => (
          <li key={row.id} className={card}>
            <h3 className="font-semibold">
              {sponsorNames.get(row.sponsorId) ?? t("m87.programme.externalSponsor")}
            </h3>
            <Badge>{t(`m87.reports.status.${camel(row.status)}`)}</Badge>
            <p>
              {t("m87.reports.period", { start: date(row.periodStart), end: date(row.periodEnd) })}
            </p>
            <p>
              {t("m87.reports.awardCount", { count: formatNumber(row.awardCount, safeLocale) })}
            </p>
            <p>
              {t("m87.reports.disbursed", { amount: amount(row.disbursedAmount, row.currency) })}
            </p>
            <p>{t("m87.applications.documents", { count: row.fileId === null ? 0 : 1 })}</p>
          </li>
        ))}
      />
    </div>
  );
}
