import type { CampusEvent } from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { Button } from "@nexus/ui-core";
import { useOnline } from "../../app/RouteGuard";
import { PlanJourneyLink } from "../m66/OccasionPicker";
import { EventDialog } from "./EventDialog";
import { EventStatusActions } from "./EventStatusActions";

/** Header row for the Events tab (add event dialog, offline note, status notice). */
export function EventsHeader({
  canManage,
  notice,
  onNotice,
}: {
  readonly canManage: boolean;
  readonly notice: MessageKey | null;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const online = useOnline();
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-section-title font-semibold">{t("m64.tab.events")}</h2>
        <div className="flex flex-wrap items-center gap-2">
          <EventDialog onNotice={onNotice} />
          {!online && canManage && (
            <span className="text-body-sm text-text-secondary">{t("m64.action.offline")}</span>
          )}
        </div>
      </div>
      {notice && (
        <p role="status" className="text-body-sm text-success-text">
          {t(notice)}
        </p>
      )}
    </>
  );
}

/** Per-event action buttons: edit, status transitions, and details toggle. */
export function EventRowActions({
  event,
  open,
  onToggle,
  onNotice,
}: {
  readonly event: CampusEvent;
  readonly open: boolean;
  readonly onToggle: () => void;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  return (
    <div className="flex flex-wrap items-center gap-2">
      <EventDialog event={event} onNotice={onNotice} />
      <EventStatusActions event={event} onNotice={onNotice} />
      {event.status !== "cancelled" && <PlanJourneyLink kind="event" sourceId={event.id} />}
      <Button
        type="button"
        variant="secondary"
        size="sm"
        className="min-h-11"
        aria-expanded={open}
        onClick={onToggle}
      >
        {t(open ? "m64.event.hideDetails" : "m64.event.showDetails")}
      </Button>
    </div>
  );
}
