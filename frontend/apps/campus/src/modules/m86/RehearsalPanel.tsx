import type { Rehearsal, RehearsalCheck, RehearsalKey } from "@nexus/contracts";
import {
  formatMoney,
  formatNumber,
  isPseudoLocale,
  SOURCE_LOCALE,
  useText,
  type MessageKey,
} from "@nexus/i18n";
import { Badge } from "@nexus/ui-core";
import { Link } from "react-router";
import { useRuntime } from "../../app/TenantRuntime";

/** What each check counts, and the page where staff put it right. */
const CHECK: Record<RehearsalKey, readonly [MessageKey, string | null]> = {
  placement: ["m86.check.placement", null],
  capacity: ["m86.check.capacity", "/academics/structure"],
  class_teacher: ["m86.check.classTeacher", "/academics/structure"],
  subjects: ["m86.check.subjects", "/academics/structure"],
  teachers: ["m86.check.teachers", "/academics/structure"],
  timetable: ["m86.check.timetable", "/timetable"],
  fee_plans: ["m86.check.feePlans", "/fees"],
  arrears: ["m86.check.arrears", "/fees"],
  refunds: ["m86.check.refunds", "/fees"],
  exams: ["m86.check.exams", "/exams"],
  report_cards: ["m86.check.reportCards", "/report-cards"],
  transport: ["m86.check.transport", "/campus/transport"],
  hostel: ["m86.check.hostel", "/campus/hostel"],
  courses: ["m86.check.courses", "/teaching/courses"],
};
const STATE: Record<
  RehearsalCheck["state"],
  readonly [MessageKey, "success" | "warning" | "neutral"]
> = {
  attention: ["m86.check.attention", "warning"],
  ok: ["m86.check.ok", "success"],
  module_off: ["m86.check.moduleOff", "neutral"],
  no_access: ["m86.check.noAccess", "neutral"],
};
const ORDER = Object.keys(STATE);

interface Props {
  readonly data: Rehearsal;
  /** Names of the classes of the run. */
  readonly classNames: ReadonlyMap<string, string>;
}

/** What is not ready for the next year, module by module (NEX-816). It informs; it never blocks. */
export function RehearsalPanel({ data, classNames }: Props) {
  const t = useText();
  const runtime = useRuntime();
  const locale = isPseudoLocale(runtime.locale) ? SOURCE_LOCALE : runtime.locale;
  const rows = [...data.checks].sort((a, b) => ORDER.indexOf(a.state) - ORDER.indexOf(b.state));
  return (
    <section aria-labelledby="rollover-rehearsal" className="space-y-3">
      <div className="space-y-1">
        <h2 id="rollover-rehearsal" className="font-semibold text-text-primary">
          {t("m86.check.heading")}
        </h2>
        <p className="text-body-sm text-text-secondary">{t("m86.check.hint")}</p>
      </div>
      <ul className="divide-y divide-border-default rounded-lg border border-border-default bg-bg-surface">
        {rows.map((row) => {
          const [label, to] = CHECK[row.key];
          const [state, tone] = STATE[row.state];
          const details = [
            ...row.classGroupIds.map((id) => classNames.get(id)),
            ...row.amounts.map(({ amount, currency }) => formatMoney(amount, currency, locale)),
          ].filter(Boolean);
          return (
            <li key={row.key} className="flex flex-wrap items-center gap-x-4 gap-y-1 p-3 text-body">
              <span className="min-w-0 flex-1">
                {row.state === "attention" && to ? (
                  <Link className="underline underline-offset-4" to={to}>
                    {t(label)}
                  </Link>
                ) : (
                  t(label)
                )}
                {details.length > 0 && (
                  <span className="block text-body-sm text-text-secondary">
                    {details.join(" · ")}
                  </span>
                )}
              </span>
              {row.state === "attention" && <strong>{formatNumber(row.count, locale)}</strong>}
              <Badge tone={tone}>{t(state)}</Badge>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
