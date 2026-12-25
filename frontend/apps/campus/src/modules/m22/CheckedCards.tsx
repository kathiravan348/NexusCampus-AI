import type { ReportCardCheck } from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useSubjects } from "@nexus/services";
import { Badge, Checkbox, type BadgeProps } from "@nexus/ui-core";

type Row = ReportCardCheck["rows"][number];
type Grade = Row["changes"][number]["before"];
const STATES: Record<Row["state"], readonly [MessageKey, NonNullable<BadgeProps["tone"]>]> = {
  new: ["m22.state.new", "info"],
  update: ["m22.state.update", "info"],
  replace: ["m22.state.replace", "warning"],
  same: ["m22.state.same", "neutral"],
  waiting: ["m22.state.waiting", "neutral"],
};
export const isReady = (row: Row) => row.state !== "same" && row.state !== "waiting";

export interface CheckedCardsProps {
  readonly check: ReportCardCheck;
  readonly names: ReadonlyMap<string, string>;
  /** Learners that are left out this time. */
  readonly left: ReadonlySet<string>;
  readonly percent: (value: number) => string;
  readonly onLeft: (left: ReadonlySet<string>) => void;
}

/** One line per learner: what the new card is, and each grade that changes. */
export function CheckedCards({ check, names, left, percent, onLeft }: CheckedCardsProps) {
  const t = useText();
  const subjects = new Map(useSubjects().data?.items.map((row) => [row.id, row.name]));
  const shown = (grade: Grade) =>
    grade === null
      ? t("m22.view.noMark")
      : grade.marksPercent === null
        ? grade.grade
        : `${grade.grade} (${t("m22.view.percent", { value: percent(grade.marksPercent) })})`;
  if (check.rows.length === 0) return <p role="status">{t("m22.make.nobody")}</p>;
  return (
    <ul className="divide-y divide-border-default" aria-label={t("m22.make.result")}>
      {check.rows.map((row) => {
        const name = names.get(row.learnerId) ?? t("term.learner");
        const [label, tone] = STATES[row.state];
        return (
          <li key={row.learnerId} className="space-y-1 py-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              {isReady(row) ? (
                <Checkbox
                  label={name}
                  checked={!left.has(row.learnerId)}
                  onCheckedChange={(on) => {
                    const next = new Set(left);
                    if (on === true) next.delete(row.learnerId);
                    else next.add(row.learnerId);
                    onLeft(next);
                  }}
                />
              ) : (
                <span>{name}</span>
              )}
              <Badge tone={tone}>{t(label)}</Badge>
            </div>
            {row.changes.length > 0 && (
              <ul className="ps-8 text-body-sm text-text-secondary">
                {row.changes.map(({ subjectId, before, after }) => (
                  <li key={subjectId}>
                    {subjects.get(subjectId) ?? t("m22.view.subject")}:{" "}
                    {row.state === "new"
                      ? shown(after)
                      : t("m22.make.change", { before: shown(before), after: shown(after) })}
                  </li>
                ))}
              </ul>
            )}
          </li>
        );
      })}
    </ul>
  );
}
