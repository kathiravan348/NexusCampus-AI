import type { Position } from "@nexus/contracts";
import { formatNumber, isPseudoLocale, SOURCE_LOCALE, useText, type MessageKey } from "@nexus/i18n";
import { usePositions } from "@nexus/services";
import { Badge, Button, EmptyState } from "@nexus/ui-core";
import { Pencil, Plus } from "lucide-react";
import { useState } from "react";
import { useOnline } from "../../app/RouteGuard";
import { useRuntime } from "../../app/TenantRuntime";
import { readFailed } from "../m35/MasteryList";
import { camel } from "../m38/SupportPlanList";
import { useM47Permission } from "./actionError";
import { PositionActions } from "./PositionActions";
import { PositionDialog } from "./PositionDialog";
import { HrQueryState } from "./StaffList";

const STATUS_TONE = { open: "success", frozen: "warning", closed: "neutral" } as const;

const RANK = { open: 0, frozen: 1, closed: 2 } as const;

/** Positions to fill first. */
const inOrder = (rows: readonly Position[]) =>
  [...rows].sort((a, b) => RANK[a.status] - RANK[b.status] || a.title.localeCompare(b.title));

/** Approved institution positions with headcount filled ratio and online-only status controls. */
export function PositionList() {
  const t = useText();
  const { locale } = useRuntime();
  const safe = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const positions = usePositions();
  const online = useOnline();
  const canManage = useM47Permission("m47.staff.manage");
  /** The position in the dialog; `"new"` adds one. */
  const [editing, setEditing] = useState<Position | "new" | null>(null);
  const [notice, setNotice] = useState<MessageKey | null>(null);

  if (!positions.data || readFailed(positions)) return <HrQueryState query={positions} />;

  return (
    <section className="space-y-3" aria-labelledby="m47-positions-title">
      <div aria-live="polite" aria-atomic="true">
        {notice && (
          <p
            role="status"
            className="rounded-md border border-border-default bg-bg-surface px-4 py-3 text-body-sm text-text-primary"
          >
            {t(notice)}
          </p>
        )}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="m47-positions-title" className="text-section-title font-semibold text-text-primary">
          {t("m47.positions.title")}
        </h2>
        {canManage && (
          <Button className="min-h-11" disabled={!online} onClick={() => setEditing("new")}>
            <Plus className="h-4 w-4" aria-hidden="true" />
            {t("m47.position.add")}
          </Button>
        )}
      </div>
      {editing !== null && (
        <PositionDialog
          position={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={() => setNotice("m47.position.saved")}
        />
      )}
      {positions.data.items.length === 0 ? (
        <EmptyState title={t("m47.positions.empty")} />
      ) : (
        <ul aria-label={t("m47.positions.label")} className="space-y-3">
          {inOrder(positions.data.items).map((row) => {
            const headingId = `m47-position-${row.id}`;
            return (
              <li
                key={row.id}
                className="flex flex-col gap-3 rounded-lg border border-border-default bg-bg-surface p-4 sm:flex-row sm:items-start sm:justify-between"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 id={headingId} className="break-words font-semibold text-text-primary">
                      {row.title}
                    </h3>
                    <Badge tone={STATUS_TONE[row.status]}>
                      {t(`m47.positionStatus.${row.status}`)}
                    </Badge>
                  </div>
                  <p className="break-words text-body-sm text-text-secondary">
                    {row.code} · {row.department} ·{" "}
                    {t(`m47.employmentType.${camel(row.employmentType)}`)}
                  </p>
                  <p className="text-body-sm text-text-primary">
                    {t("m47.positions.filled", {
                      filled: formatNumber(row.filledCount, safe),
                      headcount: formatNumber(row.headcount, safe),
                    })}
                  </p>
                </div>
                <div className="flex flex-wrap items-start gap-2">
                  {canManage && row.status !== "closed" && (
                    <Button
                      variant="secondary"
                      className="min-h-11"
                      disabled={!online}
                      aria-describedby={headingId}
                      onClick={() => setEditing(row)}
                    >
                      <Pencil className="h-4 w-4" aria-hidden="true" />
                      {t("common.edit")}
                    </Button>
                  )}
                  <PositionActions
                    positionId={row.id}
                    status={row.status}
                    describedBy={headingId}
                    onNotice={setNotice}
                  />
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
