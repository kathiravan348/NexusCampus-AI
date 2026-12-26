import { TriangleAlert } from "lucide-react";
import * as React from "react";

export interface DashboardNoteProps {
  /** When the data was last updated, e.g. a `<time>` element. */
  updated?: React.ReactNode;
  /** Why the data is not complete yet. Leave out when it is complete. */
  incomplete?: React.ReactNode;
}

/** The lines every dashboard part ends with: incomplete data first, then the last update. */
export function DashboardNote({
  updated,
  incomplete,
}: DashboardNoteProps): React.ReactElement | null {
  if (updated === undefined && incomplete === undefined) return null;
  return (
    <div className="space-y-1 text-body-sm">
      {incomplete !== undefined && (
        <p className="flex items-start gap-2 text-warning-text">
          <TriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          <span className="min-w-0 break-words">{incomplete}</span>
        </p>
      )}
      {updated !== undefined && <p className="text-text-secondary">{updated}</p>}
    </div>
  );
}
