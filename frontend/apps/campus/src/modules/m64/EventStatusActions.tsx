import type { CampusEvent, CampusEventStatus } from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useUpdateEvent } from "@nexus/services";
import { Button, Modal } from "@nexus/ui-core";
import { useState } from "react";
import { useOnline } from "../../app/RouteGuard";
import { m64ErrorKey, useM64Permission } from "./actionError";

const NEXT_STATUSES: Readonly<
  Record<CampusEventStatus, readonly ("published" | "completed" | "cancelled")[]>
> = {
  draft: ["published", "cancelled"],
  published: ["completed", "cancelled"],
  completed: [],
  cancelled: [],
};

const STATUS_META = {
  published: {
    button: "m64.event.statusAction.publish",
    title: "m64.event.statusAction.publishTitle",
    confirm: "m64.event.statusAction.publishConfirm",
    done: "m64.event.published",
    variant: "primary",
  },
  completed: {
    button: "m64.event.statusAction.complete",
    title: "m64.event.statusAction.completeTitle",
    confirm: "m64.event.statusAction.completeConfirm",
    done: "m64.event.completed",
    variant: "secondary",
  },
  cancelled: {
    button: "m64.event.statusAction.cancel",
    title: "m64.event.statusAction.cancelTitle",
    confirm: "m64.event.statusAction.cancelConfirm",
    done: "m64.event.cancelled",
    variant: "danger",
  },
} as const;

/** Online-only event status transitions (`m64.events.manage`, with confirmation). */
export function EventStatusActions({
  event,
  onNotice,
}: {
  readonly event: CampusEvent;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const online = useOnline();
  const canManage = useM64Permission("m64.events.manage");
  const updateEvent = useUpdateEvent();
  const [target, setTarget] = useState<"published" | "completed" | "cancelled" | null>(null);
  const [error, setError] = useState<MessageKey | null>(null);

  const allowed = NEXT_STATUSES[event.status];
  if (!canManage || allowed.length === 0) return null;

  async function confirmTransition(next: "published" | "completed" | "cancelled") {
    if (!online) return setError("m64.action.offline");
    setError(null);
    try {
      await updateEvent.mutateAsync({ eventId: event.id, input: { status: next } });
      setTarget(null);
      onNotice(STATUS_META[next].done);
    } catch (err) {
      setError(m64ErrorKey(err));
    }
  }

  return (
    <>
      {allowed.map((next) => {
        const meta = STATUS_META[next];
        return (
          <Modal
            key={next}
            open={target === next}
            onOpenChange={(isOpen) => (setTarget(isOpen ? next : null), !isOpen && setError(null))}
            trigger={
              <Button
                type="button"
                variant={meta.variant}
                size="sm"
                className="min-h-11"
                disabled={!online || updateEvent.isPending}
              >
                {t(meta.button)}
              </Button>
            }
            title={t(meta.title)}
            description={t(meta.confirm)}
          >
            {target === next && (
              <div className="space-y-4">
                {!online && (
                  <p className="text-body-sm text-text-secondary">{t("m64.action.offline")}</p>
                )}
                {error && (
                  <p role="alert" className="text-body-sm text-danger-text">
                    {t(error)}
                  </p>
                )}
                <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
                  <Button
                    variant="secondary"
                    className="min-h-11"
                    disabled={updateEvent.isPending}
                    onClick={() => setTarget(null)}
                  >
                    {t("common.cancel")}
                  </Button>
                  <Button
                    type="button"
                    variant={meta.variant}
                    className="min-h-11"
                    disabled={!online || updateEvent.isPending}
                    onClick={() => void confirmTransition(next)}
                  >
                    {updateEvent.isPending ? t("m64.action.saving") : t(meta.button)}
                  </Button>
                </div>
              </div>
            )}
          </Modal>
        );
      })}
    </>
  );
}
