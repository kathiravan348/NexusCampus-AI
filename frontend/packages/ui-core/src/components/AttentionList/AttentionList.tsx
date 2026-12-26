import * as React from "react";
import { Badge } from "../Badge/Badge";
import { Card } from "../Card/Card";
import { DashboardNote, type DashboardNoteProps } from "../DashboardNote/DashboardNote";
import { Skeleton } from "../Skeleton/Skeleton";

export type AttentionUrgency = "info" | "warning" | "critical";

export interface AttentionItem {
  id: string;
  /** What to do; the caller renders the link that opens the work. */
  title: React.ReactNode;
  /** Why it is on the list. */
  reason: React.ReactNode;
  /** The formatted number of things waiting. */
  count?: React.ReactNode;
  urgency: AttentionUrgency;
  /** The urgency in words, so that colour is never the only sign. */
  urgencyText: React.ReactNode;
}

export interface AttentionListProps extends DashboardNoteProps {
  title: React.ReactNode;
  items: readonly AttentionItem[];
  /** Shown when nothing is waiting. */
  emptyText: React.ReactNode;
  headingAs?: "h2" | "h3" | "h4";
  actions?: React.ReactNode;
  loading?: boolean;
  className?: string;
}

const BADGE = { info: "info", warning: "warning", critical: "danger" } as const;

/** What waits for the viewer, in the order the caller gives. */
export function AttentionList({
  title,
  items,
  emptyText,
  headingAs,
  actions,
  loading = false,
  className,
  updated,
  incomplete,
}: AttentionListProps): React.ReactElement {
  return (
    <Card
      title={title}
      actions={actions}
      headingAs={headingAs}
      className={className}
      aria-busy={loading || undefined}
    >
      {loading ? (
        <div className="space-y-2">
          <Skeleton className="h-11 w-full" />
          <Skeleton className="h-11 w-full" />
        </div>
      ) : (
        <div className="space-y-3">
          {items.length === 0 ? (
            <p className="text-body text-text-secondary">{emptyText}</p>
          ) : (
            <ul className="divide-y divide-border-default">
              {items.map((item) => (
                <li
                  key={item.id}
                  className="flex min-h-11 flex-wrap items-center justify-between gap-x-3 gap-y-1 py-2"
                >
                  <div className="min-w-0 flex-1 basis-48 break-words">
                    <div className="text-body font-medium text-text-primary">{item.title}</div>
                    <p className="text-body-sm text-text-secondary">{item.reason}</p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    {item.count !== undefined && (
                      <span className="font-mono text-body text-text-primary tabular-nums">
                        {item.count}
                      </span>
                    )}
                    <Badge tone={BADGE[item.urgency]}>{item.urgencyText}</Badge>
                  </div>
                </li>
              ))}
            </ul>
          )}
          <DashboardNote updated={updated} incomplete={incomplete} />
        </div>
      )}
    </Card>
  );
}
