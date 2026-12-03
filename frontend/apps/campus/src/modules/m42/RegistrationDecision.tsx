import type { ElectiveRegistration, RegistrationDecisionInput } from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { ApiRequestError, useDecideRegistration } from "@nexus/services";
import { Button } from "@nexus/ui-core";
import { useId, useState } from "react";
import { useOnline } from "../../app/RouteGuard";

type Decision = RegistrationDecisionInput["status"];

/**
 * Registrar decision on one submitted or waitlisted elective request (NEX-292): confirm, waitlist (not twice) or reject
 * after confirming. The server records who decided and when. Online only; a 409 shows a fixed text.
 */
export function RegistrationDecision({ registration }: { registration: ElectiveRegistration }) {
  const t = useText();
  const prefix = useId();
  const online = useOnline();
  const decide = useDecideRegistration();
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<MessageKey | null>(null);
  const busy = !online || decide.isPending;

  async function go(status: Decision) {
    setAsking(false);
    setError(null);
    try {
      await decide.mutateAsync({ registrationId: registration.id, input: { status } });
    } catch (err) {
      setError(
        err instanceof ApiRequestError && err.status === 409
          ? "m42.decision.conflict"
          : "m42.action.failed",
      );
    }
  }

  return (
    <div className="space-y-2">
      {asking ? (
        <div role="group" aria-labelledby={prefix + "ask"} className="space-y-2">
          <p id={prefix + "ask"} className="text-body-sm text-text-primary">
            {t("m42.decision.rejectConfirm")}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button className="min-h-11" onClick={() => void go("rejected")}>
              {t("m42.decision.rejectYes")}
            </Button>
            <Button variant="secondary" className="min-h-11" onClick={() => setAsking(false)}>
              {t("common.cancel")}
            </Button>
          </div>
        </div>
      ) : (
        <div role="group" aria-label={t("m42.decision.label")} className="flex flex-wrap gap-2">
          <Button className="min-h-11" disabled={busy} onClick={() => void go("confirmed")}>
            {decide.isPending ? t("m42.action.saving") : t("m42.decision.confirm")}
          </Button>
          {registration.status !== "waitlisted" && (
            <Button
              variant="secondary"
              className="min-h-11"
              disabled={busy}
              onClick={() => void go("waitlisted")}
            >
              {t("m42.decision.waitlist")}
            </Button>
          )}
          <Button
            variant="secondary"
            className="min-h-11"
            disabled={busy}
            onClick={() => setAsking(true)}
          >
            {t("m42.decision.reject")}
          </Button>
        </div>
      )}
      {!online && <p className="text-body-sm text-text-secondary">{t("m42.action.offline")}</p>}
      {error && (
        <p role="alert" className="text-body-sm text-danger-text">
          {t(error)}
        </p>
      )}
    </div>
  );
}
