import * as React from "react";
import { Card } from "../Card/Card";
import { DashboardNote, type DashboardNoteProps } from "../DashboardNote/DashboardNote";
import { SeriesChart, type ChartKind, type ChartPoint } from "../SeriesChart/SeriesChart";
import { Skeleton } from "../Skeleton/Skeleton";

export interface SeriesCardProps extends DashboardNoteProps {
  title: React.ReactNode;
  points: readonly ChartPoint[];
  /** What the chart shows, for screen readers. */
  chartLabel: string;
  /** Text of the control that opens the table with the numbers. */
  tableLabel: string;
  /** Column headings of that table: what is compared, and the figure. */
  columns: readonly [React.ReactNode, React.ReactNode];
  /** Shown instead of the chart when there are no points. */
  emptyText: React.ReactNode;
  headingAs?: "h2" | "h3" | "h4";
  actions?: React.ReactNode;
  loading?: boolean;
  className?: string;
}

/** A chart with its numbers in a table, so that the picture is never the only source. */
export function SeriesCard({
  kind,
  title,
  points,
  chartLabel,
  tableLabel,
  columns,
  emptyText,
  headingAs,
  actions,
  loading = false,
  className,
  updated,
  incomplete,
}: SeriesCardProps & { kind: Extract<ChartKind, "bar" | "line"> }): React.ReactElement {
  return (
    <Card
      title={title}
      actions={actions}
      headingAs={headingAs}
      className={className}
      aria-busy={loading || undefined}
    >
      {loading ? (
        <Skeleton className="h-32 w-full" />
      ) : (
        <div className="space-y-3">
          {points.length === 0 ? (
            <p className="text-body text-text-secondary">{emptyText}</p>
          ) : (
            <>
              <SeriesChart kind={kind} points={points} label={chartLabel} />
              <details className="text-body-sm">
                <summary className="min-h-6 cursor-pointer rounded-md text-brand-primary-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary">
                  {tableLabel}
                </summary>
                <table className="mt-2 w-full text-start">
                  <thead>
                    <tr className="border-b border-border-default text-text-secondary">
                      <th scope="col" className="py-1 pe-2 text-start font-medium">
                        {columns[0]}
                      </th>
                      <th scope="col" className="py-1 text-end font-medium">
                        {columns[1]}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {points.map((point, index) => (
                      <tr key={index} className="border-b border-border-default">
                        <th
                          scope="row"
                          className="break-words py-1 pe-2 text-start font-normal text-text-primary"
                        >
                          {point.label}
                        </th>
                        <td className="py-1 text-end tabular-nums text-text-primary">
                          {point.valueText}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </details>
            </>
          )}
          <DashboardNote updated={updated} incomplete={incomplete} />
        </div>
      )}
    </Card>
  );
}
