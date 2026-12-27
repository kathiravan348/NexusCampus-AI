import type { ServiceRequest } from "@nexus/contracts";
import { Pager, onPage, usePageState } from "../../app/Pager";
import { useText } from "@nexus/i18n";
import { Badge, Button, EmptyState } from "@nexus/ui-core";
import { useId, useState, type ReactNode } from "react";
import { camel } from "../m38/SupportPlanList";

export function RequestList({
  rows,
  label,
  renderDetail,
}: {
  readonly rows: readonly ServiceRequest[];
  readonly label: string;
  readonly renderDetail: (request: ServiceRequest) => ReactNode;
}) {
  const t = useText();
  const listId = useId();
  const [selected, setSelected] = useState<string | null>(null);
  const paging = usePageState();

  if (rows.length === 0) return <EmptyState title={t("m63.list.empty")} />;
  return (
    <>
      <ul aria-label={label} className="space-y-3">
        {onPage(rows, paging).map((row, index) => {
          const expanded = selected === row.id;
          const panelId = `${listId}-request-${index}`;
          return (
            <li
              key={row.id}
              className="min-w-0 space-y-3 rounded-lg border border-border-default bg-bg-surface p-4"
            >
              <p className="text-body-sm text-text-secondary">{row.reference}</p>
              <h2 className="break-words font-semibold text-text-primary">{row.subject}</h2>
              <div className="flex flex-wrap gap-2">
                <Badge>{t(`m63.kind.${camel(row.kind)}`)}</Badge>
                <Badge>{t(`m63.status.${camel(row.status)}`)}</Badge>
                <Badge>{t(`m63.priority.${camel(row.priority)}`)}</Badge>
                {row.anonymous && <Badge>{t("m63.list.anonymous")}</Badge>}
              </div>
              <p className="text-body-sm text-text-secondary">
                {t("m63.list.due", { due: new Date(row.dueBy) })}
              </p>
              <Button
                variant="secondary"
                className="min-h-11"
                aria-expanded={expanded}
                aria-controls={panelId}
                onClick={() => setSelected(expanded ? null : row.id)}
              >
                {t(expanded ? "m63.list.hideDetails" : "m63.list.viewDetails")}
              </Button>
              <div id={panelId} hidden={!expanded}>
                {expanded && renderDetail(row)}
              </div>
            </li>
          );
        })}
      </ul>
      <Pager state={paging} data={{ total: rows.length }} loading={false} />
    </>
  );
}
