import { FacilityBookingDecisionInputSchema, type FacilityBooking } from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useCancelFacilityBooking, useDecideBooking } from "@nexus/services";
import { Button, Modal, Textarea } from "@nexus/ui-core";
import { useRef, useState, type FormEvent } from "react";
import { useFacilityWrite } from "./facilityWrite";

type Action = "confirmed" | "rejected" | "cancelled";

const TITLE: Record<Action, MessageKey> = {
  confirmed: "m59.bookingAction.confirm",
  rejected: "m59.bookingAction.reject",
  cancelled: "m59.bookingAction.cancel",
};

/** Cancel for the booker or a manager; confirm / reject for managers. Online only. */
export function BookingActions({
  booking,
  canManage,
  viewerPersonId,
}: {
  readonly booking: FacilityBooking;
  readonly canManage: boolean;
  readonly viewerPersonId: string | null;
}) {
  const t = useText();
  const decide = useDecideBooking();
  const cancel = useCancelFacilityBooking();
  const { online, busy, error, setError, save } = useFacilityWrite("m59.booking.clash");
  const [action, setAction] = useState<Action | null>(null);
  const [invalid, setInvalid] = useState(false);
  const note = useRef<HTMLTextAreaElement>(null);
  const trigger = useRef<HTMLButtonElement | null>(null);
  const live = booking.status === "requested" || booking.status === "confirmed";
  const notEnded = Date.parse(booking.endsAt) > Date.now();
  const canCancel = live && notEnded && (canManage || booking.bookedByPersonId === viewerPersonId);
  const canDecide = canManage && booking.status === "requested";
  if (!canCancel && !canDecide && !action) return null;

  function open(next: Action, button: HTMLButtonElement) {
    trigger.current = button;
    setError(null);
    setInvalid(false);
    setAction(next);
  }

  function close() {
    setAction(null);
    requestAnimationFrame(() => trigger.current?.focus());
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (action === "cancelled") {
      if (!canCancel) return;
      void save(async () => {
        await cancel.mutateAsync({ bookingId: booking.id });
        close();
      });
      return;
    }
    if (!canDecide || action === null) return;
    const parsed = FacilityBookingDecisionInputSchema.safeParse({
      decision: action,
      rejectionNote: action === "rejected" ? note.current?.value.trim() || null : null,
    });
    if (!parsed.success) {
      setInvalid(true);
      note.current?.focus();
      return;
    }
    void save(async () => {
      await decide.mutateAsync({ bookingId: booking.id, input: parsed.data });
      close();
    });
  }

  const button = (next: Action, variant: "primary" | "secondary") => (
    <Button
      variant={variant}
      className="min-h-11"
      aria-haspopup="dialog"
      disabled={!online || busy}
      onClick={(event) => open(next, event.currentTarget)}
    >
      {t(TITLE[next])}
    </Button>
  );

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        {canDecide && button("confirmed", "primary")}
        {canDecide && button("rejected", "secondary")}
        {canCancel && button("cancelled", "secondary")}
      </div>
      {!online && <p role="status">{t("m59.action.offline")}</p>}
      <Modal
        title={t(TITLE[action ?? "confirmed"])}
        open={action !== null}
        onOpenChange={(next) => {
          if (next || busy) return;
          close();
        }}
      >
        <form noValidate onSubmit={submit} className="space-y-3">
          {action === "rejected" ? (
            <Textarea
              ref={note}
              label={t("m59.bookingAction.rejectionNote")}
              error={invalid ? t("m59.action.invalidField") : undefined}
              onChange={() => setInvalid(false)}
              disabled={!online || busy}
              maxLength={300}
              required
            />
          ) : (
            <p className="text-body-sm text-text-secondary">
              {t(
                action === "cancelled"
                  ? "m59.bookingAction.cancelHint"
                  : "m59.bookingAction.confirmHint",
              )}
            </p>
          )}
          {!online && <p role="status">{t("m59.action.offline")}</p>}
          {error && (
            <p role="alert" className="text-body-sm text-danger-text">
              {t(error)}
            </p>
          )}
          <Button type="submit" className="min-h-11" disabled={!online || busy}>
            {t("m59.action.confirm")}
          </Button>
        </form>
      </Modal>
    </div>
  );
}
