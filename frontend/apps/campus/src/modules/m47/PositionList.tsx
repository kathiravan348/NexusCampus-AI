import { formatNumber, isPseudoLocale, SOURCE_LOCALE, useText, type MessageKey } from "@nexus/i18n";
import { usePositions } from "@nexus/services";
import { Badge, EmptyState } from "@nexus/ui-core";
import { useState } from "react";
import { useRuntime } from "../../app/TenantRuntime";
import { readFailed } from "../m35/MasteryList";
import { camel } from "../m38/SupportPlanList";
import { PositionActions } from "./PositionActions";
import { HrQueryState } from "./StaffList";

const STATUS_TONE = { open: "success", frozen: "warning", closed: "neutral" } as const;

/** Approved institution positions with headcount filled ratio and online-only status controls. */
export function PositionList() {
  const t = useText();
  const { locale } = useRuntime();
  const safe = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const positions = usePositions();
  const [notice, setNotice] = useState<MessageKey | null>(null);

  if (!positions.data || readFailed(positions)) return <HrQueryState query={positions} />;

  return (
    <section className="space-y-3" aria-labelledby="m47-positions-title">
      <div aria-live="polite" aria-atomic="true">
        {notice && (
          <p
            role="status"
            className="rounded-md border border-border-default bg-bg-surface px-4 py-3 text-body-sm text-text-primary"
          >
            {t(notice)}
          </p>
        )}
      </div>
      <h2 id="m47-positions-title" className="text-section-title font-semibold text-text-primary">
        {t("m47.positions.title")}
      </h2>
      {positions.data.items.length === 0 ? (
        <EmptyState title={t("m47.positions.empty")} />
      ) : (
        <ul aria-label={t("m47.positions.label")} className="space-y-3">
          {positions.data.items.map((row) => {
            const headingId = `m47-position-${row.id}`;
            return (
              <li
                key={row.id}
                className="flex flex-col gap-3 rounded-lg border border-border-default bg-bg-surface p-4 sm:flex-row sm:items-start sm:justify-between"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 id={headingId} className="break-words font-semibold text-text-primary">
                      {row.title}
                    </h3>
                    <Badge tone={STATUS_TONE[row.status]}>
                      {t(`m47.positionStatus.${row.status}`)}
                    </Badge>
                  </div>
                  <p className="break-words text-body-sm text-text-secondary">
                    {row.code} · {row.department} ·{" "}
                    {t(`m47.employmentType.${camel(row.employmentType)}`)}
                  </p>
                  <p className="text-body-sm text-text-primary">
                    {t("m47.positions.filled", {
                      filled: formatNumber(row.filledCount, safe),
                      headcount: formatNumber(row.headcount, safe),
                    })}
                  </p>
                </div>
                <PositionActions
                  positionId={row.id}
                  status={row.status}
                  describedBy={headingId}
                  onNotice={setNotice}
                />
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
