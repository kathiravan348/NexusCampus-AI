import { GroupKpiCodeSchema, type GroupKpiCode, type GroupKpiValue } from "@nexus/contracts";
import { formatDate, formatMoney, formatNumber, useText } from "@nexus/i18n";
import { useComparisonSuggestions, useGroupKpis } from "@nexus/services";
import { Badge, EmptyState } from "@nexus/ui-core";
import { TimeQueryState } from "../m49/StaffPicker";
import { ComparisonDecision } from "./ComparisonDecision";
import { card, MoreRows, useFormatLocale, useGroupNames, usePercent } from "./shared";

const CODE_KEY = {
  enrolment: "m73.kpi.enrolment",
  attendance_rate: "m73.kpi.attendanceRate",
  fee_collection_rate: "m73.kpi.feeCollectionRate",
  fees_outstanding: "m73.kpi.feesOutstanding",
  staff_count: "m73.kpi.staffCount",
  staff_attendance_rate: "m73.kpi.staffAttendanceRate",
  admissions_conversion: "m73.kpi.admissionsConversion",
  learner_staff_ratio: "m73.kpi.learnerStaffRatio",
} as const satisfies Readonly<Record<GroupKpiCode, string>>;

/** Totals only, never a person (D216 rule 1). A cell built from fewer than five people arrives without a value. */
export function FiguresTab({ canDecide }: { readonly canDecide: boolean }) {
  const t = useText();
  const figures = useGroupKpis();
  const rows = figures.data?.items;
  return (
    <div className="space-y-6">
      <section className="space-y-4">
        <h2 className="text-section-title font-semibold">{t("m73.tab.figures")}</h2>
        {!rows ? (
          <TimeQueryState query={figures} />
        ) : rows.length === 0 ? (
          <EmptyState title={t("m73.figures.empty")} />
        ) : (
          <>
            <ul aria-label={t("m73.tab.figures")} className="grid gap-3 md:grid-cols-2">
              {GroupKpiCodeSchema.options.map((code) => {
                const cells = rows.filter((row) => row.code === code);
                return cells.length === 0 ? null : (
                  <FigureCard key={code} code={code} cells={cells} />
                );
              })}
            </ul>
            {figures.data && <MoreRows page={figures.data} />}
          </>
        )}
      </section>
      <Comparisons canDecide={canDecide} />
    </div>
  );
}

function FigureCard({
  code,
  cells,
}: {
  readonly code: GroupKpiCode;
  readonly cells: readonly GroupKpiValue[];
}) {
  const t = useText();
  const { locale } = useFormatLocale();
  const names = useGroupNames();
  const percent = usePercent();
  const scope = (cell: GroupKpiValue) => {
    if (cell.campusId !== null) return names.campus(cell.campusId);
    return cell.institutionId !== null ? names.institution(cell.institutionId) : names.group;
  };
  const value = (cell: GroupKpiValue) => {
    if (cell.suppressed) return t("m73.figures.suppressed");
    if (cell.value === null) return t("m73.figures.noData");
    if (cell.unit === "bps") return percent(cell.value);
    if (cell.currency !== null) return formatMoney(cell.value, cell.currency, locale);
    const count = formatNumber(cell.value, locale);
    return code === "learner_staff_ratio" ? t("m73.figures.ratio", { count }) : count;
  };
  const periods = [...new Set(cells.map((cell) => `${cell.periodFrom}|${cell.periodTo}`))];
  return (
    <li className={card}>
      <h3 className="font-semibold text-text-primary">{t(CODE_KEY[code])}</h3>
      {periods.map((period) => {
        const inPeriod = cells.filter((cell) => `${cell.periodFrom}|${cell.periodTo}` === period);
        const first = inPeriod[0];
        return !first ? null : (
          <div key={period} className="space-y-2">
            <p className="text-body-sm text-text-secondary">
              {t("m73.period", {
                from: formatDate(first.periodFrom, { locale }),
                to: formatDate(first.periodTo, { locale }),
              })}
            </p>
            <dl className="space-y-1">
              {inPeriod.map((cell) => (
                <div
                  key={`${cell.institutionId}:${cell.campusId}`}
                  className="flex flex-wrap justify-between gap-x-4"
                >
                  <dt className="text-text-secondary">{scope(cell)}</dt>
                  <dd className={cell.value === null ? "text-text-secondary" : "font-semibold"}>
                    {value(cell)}
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        );
      })}
    </li>
  );
}

function Comparisons({ canDecide }: { readonly canDecide: boolean }) {
  const t = useText();
  const { locale } = useFormatLocale();
  const names = useGroupNames();
  const query = useComparisonSuggestions();
  const rows = query.data?.items;
  return (
    <section className="space-y-4">
      <h2 className="text-section-title font-semibold">{t("m73.comparison.title")}</h2>
      {!rows ? (
        <TimeQueryState query={query} />
      ) : rows.length === 0 ? (
        <EmptyState title={t("m73.comparison.empty")} />
      ) : (
        <ul aria-label={t("m73.comparison.title")} className="space-y-3">
          {rows.map((row) => (
            <li key={row.id} className={card}>
              <div className="flex flex-wrap gap-2">
                <Badge tone="info">{t("m73.comparison.aiLabel")}</Badge>
                <Badge>{t(`m73.decision.${row.decision}`)}</Badge>
              </div>
              <h3 className="font-semibold">
                {row.kpiCodes.map((code) => t(CODE_KEY[code])).join(" · ")}
              </h3>
              <p className="text-body-sm text-text-secondary">
                {row.institutionIds.map(names.institution).join(" · ")}
              </p>
              <p className="text-body-sm text-text-secondary">
                {t("m73.period", {
                  from: formatDate(row.periodFrom, { locale }),
                  to: formatDate(row.periodTo, { locale }),
                })}
              </p>
              <p className="whitespace-pre-wrap">{row.summary}</p>
              <ul className="list-disc ps-5">
                {row.reasons.map((reason) => (
                  <li key={reason}>{reason}</li>
                ))}
              </ul>
              {canDecide && <ComparisonDecision row={row} />}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
