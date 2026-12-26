import type { LeaveRequest, LeaveRequestStatus } from "@nexus/contracts";
import { formatDate, isPseudoLocale, SOURCE_LOCALE, useText } from "@nexus/i18n";
import { Badge, type BadgeProps } from "@nexus/ui-core";
import type { ReactNode } from "react";
import { useRuntime } from "../../app/TenantRuntime";

const TONES: Readonly<Record<LeaveRequestStatus, NonNullable<BadgeProps["tone"]>>> = {
  pending: "warning",
  approved: "success",
  rejected: "danger",
  cancelled: "neutral",
};

/** Leave requests with their days, state and reason, for a family and for staff (NEX-884). */
export function LeaveList({
  rows,
  nameOf,
  actions,
}: {
  readonly rows: readonly LeaveRequest[];
  readonly nameOf?: (learnerId: string) => string;
  readonly actions?: (row: LeaveRequest) => ReactNode;
}) {
  const t = useText();
  const { locale } = useRuntime();
  const shown = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const day = (value: string) => formatDate(value, { locale: shown });
  return (
    <ul className="space-y-3">
      {rows.map((row) => (
        <li
          key={row.id}
          className="min-w-0 space-y-2 rounded-lg border border-border-default bg-bg-surface p-3"
        >
          {nameOf && (
            <p className="break-words font-semibold text-text-primary">{nameOf(row.learnerId)}</p>
          )}
          <div className="flex flex-wrap items-center gap-2 text-text-primary">
            <span>
              {row.from === row.to
                ? day(row.from)
                : t("m17.leave.days", { from: day(row.from), to: day(row.to) })}
            </span>
            <Badge tone={TONES[row.status]}>{t(`m17.leave.status.${row.status}`)}</Badge>
          </div>
          <p className="break-words text-body-sm text-text-secondary">
            {t("m17.leave.reason")}: {row.reason}
          </p>
          {actions?.(row)}
        </li>
      ))}
    </ul>
  );
}
