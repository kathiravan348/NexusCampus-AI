import { Minus, TrendingDown, TrendingUp } from "lucide-react";
import * as React from "react";
import { cn } from "../../lib/cn";
import { Card, type CardProps } from "../Card/Card";
import { DashboardNote, type DashboardNoteProps } from "../DashboardNote/DashboardNote";
import { Skeleton } from "../Skeleton/Skeleton";

export type FigureDirection = "up" | "down" | "flat";
/** Whether the change is welcome. More absences is `negative` although the number goes up. */
export type FigureTone = "neutral" | "positive" | "negative";

export interface FigureChange {
  direction: FigureDirection;
  /** The change in words, e.g. "4% more than last month". */
  text: React.ReactNode;
  tone?: FigureTone;
}

export interface FigureCardProps
  extends Omit<CardProps, "title" | "children" | "actions" | "footer">, DashboardNoteProps {
  label: React.ReactNode;
  /** The formatted figure, or a short text such as "No data" with `empty`. */
  value: React.ReactNode;
  change?: FigureChange;
  /** The value is a text, not a figure: shown smaller. */
  empty?: boolean;
  loading?: boolean;
}

const ICONS = { up: TrendingUp, down: TrendingDown, flat: Minus };
const TONES: Record<FigureTone, string> = {
  neutral: "text-text-secondary",
  positive: "text-success-text",
  negative: "text-danger-text",
};

/** An amount in crores: a little smaller, so that it stays on one line in a narrow tile. */
const isLong = (value: React.ReactNode) => typeof value === "string" && value.length > 13;

/** One figure of a dashboard with its change, last update and a warning when the data is incomplete. */
export const FigureCard = React.forwardRef<HTMLDivElement, FigureCardProps>(
  (
    {
      label,
      value,
      change,
      empty = false,
      loading = false,
      updated,
      incomplete,
      headingAs: Heading = "h2",
      className,
      ...props
    },
    ref,
  ) => {
    const Icon = change && ICONS[change.direction];
    return (
      <Card
        ref={ref}
        className={cn("h-full", className)}
        aria-busy={loading || undefined}
        {...props}
      >
        <div className="space-y-2">
          <Heading className="break-words text-body-sm font-medium text-text-primary sm:text-body">
            {label}
          </Heading>
          {loading ? (
            <>
              <Skeleton className="h-7 w-36" />
              <Skeleton className="h-3.5 w-24" />
            </>
          ) : (
            <>
              <p
                className={cn(
                  "break-words",
                  empty
                    ? "text-body text-text-secondary"
                    : "font-mono text-text-primary tabular-nums",
                  !empty && (isLong(value) ? "text-section-title font-medium" : "text-number-lg"),
                )}
              >
                {value}
              </p>
              {change && Icon && (
                <p
                  className={cn(
                    "flex items-center gap-2 text-body-sm",
                    TONES[change.tone ?? "neutral"],
                  )}
                >
                  <Icon aria-hidden="true" className="size-4 shrink-0" />
                  {change.text}
                </p>
              )}
              <DashboardNote updated={updated} incomplete={incomplete} />
            </>
          )}
        </div>
      </Card>
    );
  },
);
FigureCard.displayName = "FigureCard";
