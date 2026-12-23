import * as React from "react";
import { cn } from "../../lib/cn";

export type ChartKind = "bar" | "line" | "pie" | "kpi";

export interface ChartPoint {
  label: string;
  /** Zero or more. */
  value: number;
  /** The value as it is shown, e.g. "£602.00". */
  valueText: string;
}

export interface SeriesChartProps {
  kind: ChartKind;
  points: readonly ChartPoint[];
  /** What the chart shows, for screen readers. Show the numbers themselves beside the chart. */
  label: string;
  className?: string;
}

const FILL = [
  "bg-chart-series-1",
  "bg-chart-series-2",
  "bg-chart-series-3",
  "bg-chart-series-4",
  "bg-chart-series-5",
  "bg-chart-series-6",
] as const;
const STROKE = [
  "stroke-chart-series-1",
  "stroke-chart-series-2",
  "stroke-chart-series-3",
  "stroke-chart-series-4",
  "stroke-chart-series-5",
  "stroke-chart-series-6",
] as const;
/** A pie has at most this many parts: one per series colour. */
export const PIE_PARTS = FILL.length;

/** One series of numbers as bars, a line, a pie or one number. Colours come from the theme; time runs from the start side. */
export function SeriesChart({
  kind,
  points,
  label,
  className,
}: SeriesChartProps): React.ReactElement | null {
  if (points.length === 0) return null;
  const Body = { bar: Bars, line: Line, pie: Pie, kpi: OneNumber }[kind];
  return (
    <div role="img" aria-label={label} className={cn("min-w-0", className)}>
      <Body points={points} />
    </div>
  );
}

interface BodyProps {
  readonly points: readonly ChartPoint[];
}
const topOf = (points: readonly ChartPoint[]) =>
  Math.max(...points.map((point) => point.value)) || 1;

function Bars({ points }: BodyProps) {
  const top = topOf(points);
  return (
    <div className="space-y-2">
      {points.map(({ label, value, valueText }, index) => (
        <div key={index} className="space-y-1 text-body-sm">
          <div className="flex flex-wrap justify-between gap-x-2">
            <span className="min-w-0 break-words text-text-primary">{label}</span>
            <span className="tabular-nums text-text-secondary">{valueText}</span>
          </div>
          <div className="h-3 w-full rounded-md bg-bg-raised">
            <div
              data-bar=""
              className="h-full rounded-md bg-chart-series-1"
              style={{ width: `${(value / top) * 100}%` }}
            />
          </div>
        </div>
      ))}
    </div>
  );
}

function Line({ points }: BodyProps) {
  const top = topOf(points);
  const step = 100 / Math.max(points.length - 1, 1);
  const path = points
    .map(({ value }, index) => `${index * step},${40 - (value / top) * 38}`)
    .join(" ");
  const highest = points.find((point) => point.value === top);
  return (
    <div className="space-y-1 text-body-sm text-text-secondary">
      <p className="tabular-nums">{highest?.valueText}</p>
      <svg
        viewBox="0 0 100 40"
        preserveAspectRatio="none"
        className="h-32 w-full border-b border-border-default rtl:-scale-x-100"
      >
        <polyline
          points={path}
          fill="none"
          strokeWidth={2}
          vectorEffect="non-scaling-stroke"
          className="stroke-chart-series-1"
        />
      </svg>
      <div className="flex justify-between gap-2">
        <span>{points[0]?.label}</span>
        <span>{points.at(-1)?.label}</span>
      </div>
    </div>
  );
}

function Pie({ points }: BodyProps) {
  const total = points.reduce((sum, point) => sum + point.value, 0) || 1;
  const starts = points.map(
    (_, index) => (points.slice(0, index).reduce((sum, p) => sum + p.value, 0) / total) * 100,
  );
  return (
    <div className="flex flex-wrap items-center gap-4">
      {/* A circle with this radius is 100 units around, so a part is as long as its share. */}
      <svg viewBox="0 0 48 48" className="size-32 shrink-0 -rotate-90">
        {points.map(({ value }, index) => (
          <circle
            key={index}
            cx={24}
            cy={24}
            r={15.9155}
            fill="none"
            strokeWidth={12}
            strokeDasharray={`${(value / total) * 100} 100`}
            strokeDashoffset={-(starts[index] ?? 0)}
            className={STROKE[index % STROKE.length]}
          />
        ))}
      </svg>
      <ul className="min-w-0 space-y-1 text-body-sm">
        {points.map(({ label, valueText }, index) => (
          <li key={index} className="flex items-center gap-2">
            <span className={cn("size-3 shrink-0 rounded-md", FILL[index % FILL.length])} />
            <span className="min-w-0 break-words text-text-primary">{label}</span>
            <span className="tabular-nums text-text-secondary">{valueText}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function OneNumber({ points }: BodyProps) {
  return (
    <div>
      <p className="text-page-title font-semibold tabular-nums text-text-primary">
        {points[0]?.valueText}
      </p>
      <p className="text-body-sm text-text-secondary">{points[0]?.label}</p>
    </div>
  );
}
