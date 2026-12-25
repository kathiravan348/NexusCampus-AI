import {
  PromotionActionSchema,
  type PromotionAction,
  type PromotionDecision,
} from "@nexus/contracts";
import { isKnownMessageKey, useText, type MessageKey } from "@nexus/i18n";
import { useClassGroups } from "@nexus/services";
import { Button, Checkbox, EmptyState, Select } from "@nexus/ui-core";
import { useState } from "react";
import { useLearnerNames } from "../m18/InvoicesTab";

interface Props {
  readonly decisions: readonly PromotionDecision[];
  /** All decisions behind the list; more than are shown asks for a class. */
  readonly total?: number;
  readonly action: PromotionAction | "";
  readonly onAction: (action: string) => void;
  /** Set for `m86.rollover.manage` while the dry run is ready: rows can be changed (D84, NEX-815). */
  readonly onChange?: (decisions: readonly PromotionDecision[]) => void;
}

const columns = [
  "term.learner",
  "m86.decision.action",
  "m86.decision.target",
  "m86.decision.reason",
] as const;

function knownReason(key: string | null): key is MessageKey {
  return key !== null && isKnownMessageKey(key);
}

export function PromotionDecisions({ decisions, total = 0, action, onAction, onChange }: Props) {
  const t = useText();
  const names = useLearnerNames(true);
  const groups = useClassGroups();
  const groupNames = new Map(groups.data?.items.map((group) => [group.id, group.name]));
  const rows = decisions.filter((decision) => !action || decision.action === action);
  const unavailable = t("m86.decision.unavailable");
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());
  const chosen = rows.filter((row) => ticked.has(row.id));
  const tick = (ids: readonly string[], on: boolean) =>
    setTicked((current) => {
      const next = new Set(current);
      for (const id of ids) {
        if (on) next.add(id);
        else next.delete(id);
      }
      return next;
    });

  return (
    <section aria-labelledby="promotion-decisions" className="space-y-3">
      <h2 id="promotion-decisions" className="font-semibold text-text-primary">
        {t("m86.decision.heading")}
      </h2>
      <Select
        label={t("m86.decision.filter")}
        className="min-h-11"
        value={action}
        options={[
          { value: "", label: t("m86.decision.all") },
          ...PromotionActionSchema.options.map((value) => ({
            value,
            label: t(`m86.action.${value}`),
          })),
        ]}
        onChange={(event) => onAction(event.target.value)}
      />
      {total > decisions.length && (
        <p role="status" className="text-body-sm text-text-secondary">
          {t("m86.decision.more", { shown: decisions.length, total })}
        </p>
      )}
      {onChange && rows.length > 0 && (
        <div className="flex flex-wrap items-center gap-4">
          <Checkbox
            label={t("m86.change.selectAll")}
            checked={chosen.length === rows.length}
            onCheckedChange={(on) =>
              tick(
                rows.map((row) => row.id),
                on === true,
              )
            }
          />
          <Button
            variant="secondary"
            className="min-h-11"
            disabled={chosen.length === 0}
            onClick={() => onChange(chosen)}
          >
            {t("m86.change.selected", { count: chosen.length })}
          </Button>
        </div>
      )}
      {rows.length === 0 ? (
        <EmptyState title={t("m86.decision.none")} />
      ) : (
        <table aria-labelledby="promotion-decisions" className="block w-full text-start sm:table">
          <thead className="sr-only sm:not-sr-only sm:table-header-group">
            <tr>
              {columns.map((key) => (
                <th key={key} scope="col" className="p-2 text-start text-body-sm">
                  {t(key)}
                </th>
              ))}
              {onChange && (
                <th scope="col" className="p-2 text-start text-body-sm">
                  <span className="sr-only">{t("m86.change.open")}</span>
                </th>
              )}
            </tr>
          </thead>
          <tbody className="grid gap-3 sm:table-row-group">
            {rows.map((decision) => {
              const fields = [
                names.get(decision.learnerId) ?? t("m86.decision.learnerFallback"),
                t(`m86.action.${decision.action}`),
                (decision.toClassGroupId && groupNames.get(decision.toClassGroupId)) ?? unavailable,
                knownReason(decision.reasonKey) ? t(decision.reasonKey) : unavailable,
              ];
              return (
                <tr
                  key={decision.id}
                  className="block rounded-lg border border-border-default bg-bg-surface p-2 sm:table-row"
                >
                  {columns.map((key, index) => (
                    <td key={key} className="grid min-w-0 gap-1 p-2 align-top sm:table-cell">
                      <span
                        aria-hidden="true"
                        className="text-body-sm text-text-secondary sm:hidden"
                      >
                        {t(key)}
                      </span>
                      {index === 0 && onChange ? (
                        <Checkbox
                          label={fields[0]}
                          checked={ticked.has(decision.id)}
                          onCheckedChange={(on) => tick([decision.id], on === true)}
                        />
                      ) : (
                        <span>{fields[index]}</span>
                      )}
                      {key === "m86.decision.action" && decision.overriddenByStaffProfileId && (
                        <span className="block text-body-sm text-text-secondary">
                          {t("m86.decision.changed")}
                        </span>
                      )}
                    </td>
                  ))}
                  {onChange && (
                    <td className="p-2 align-top sm:table-cell">
                      <Button
                        variant="secondary"
                        className="min-h-11"
                        aria-label={`${t("m86.change.open")}: ${fields[0]}`}
                        onClick={() => onChange([decision])}
                      >
                        {t("m86.change.open")}
                      </Button>
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </section>
  );
}
