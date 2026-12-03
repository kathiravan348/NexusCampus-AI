import type { BookingCancelInput } from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { ApiRequestError, useCancelBooking } from "@nexus/services";
import { Button } from "@nexus/ui-core";
import { useId, useState } from "react";
import { useOnline } from "../../app/RouteGuard";

/**
 * Cancel one booked class session (NEX-309, D108). The confirm step asks who cancels: the institution always returns
 * the pack session; a learner who cancels less than a day before the start keeps it used. Online only.
 */
export function BookingCancelButton({ bookingId }: { bookingId: string }) {
  const t = useText();
  const prefix = useId();
  const online = useOnline();
  const cancel = useCancelBooking();
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<MessageKey | null>(null);

  async function go(by: BookingCancelInput["by"]) {
    setAsking(false);
    setError(null);
    try {
      await cancel.mutateAsync({ bookingId, input: { by } });
    } catch (err) {
      setError(
        err instanceof ApiRequestError && err.status === 409
          ? "m41.cancel.conflict"
          : "m41.action.failed",
      );
    }
  }

  return (
    <div className="space-y-2">
      {asking ? (
        <div role="group" aria-labelledby={prefix + "who"} className="space-y-2">
          <p id={prefix + "who"} className="font-semibold text-text-primary">
            {t("m41.cancel.who")}
          </p>
          <p className="text-body-sm text-text-secondary">{t("m41.cancel.rule")}</p>
          <div className="flex flex-wrap gap-2">
            <Button className="min-h-11" onClick={() => void go("institution")}>
              {t("m41.cancel.byInstitution")}
            </Button>
            <Button variant="secondary" className="min-h-11" onClick={() => void go("learner")}>
              {t("m41.cancel.byLearner")}
            </Button>
            <Button variant="secondary" className="min-h-11" onClick={() => setAsking(false)}>
              {t("m41.cancel.keep")}
            </Button>
          </div>
        </div>
      ) : (
        <Button
          variant="secondary"
          className="min-h-11"
          disabled={!online || cancel.isPending}
          onClick={() => setAsking(true)}
        >
          {cancel.isPending ? t("m41.action.saving") : t("m41.cancel.open")}
        </Button>
      )}
      {!online && <p className="text-body-sm text-text-secondary">{t("m41.action.offline")}</p>}
      {error && (
        <p role="alert" className="text-body-sm text-danger-text">
          {t(error)}
        </p>
      )}
    </div>
  );
}
