import { useText, type MessageKey } from "@nexus/i18n";
import { ApiRequestError } from "@nexus/services";
import { Button } from "@nexus/ui-core";
import { useState } from "react";
import { useOnline } from "../../app/RouteGuard";

/**
 * One online circulation write (return, renew, cancel a hold) with an optional confirm step. Offline it is disabled
 * with the reason; a 409 shows the given fixed text and never echoes the server's message.
 */
export function CirculationActionButton({
  label,
  run,
  conflict,
  confirm,
}: {
  label: string;
  run: () => Promise<unknown>;
  conflict: MessageKey;
  confirm?: string;
}) {
  const t = useText();
  const online = useOnline();
  const [asking, setAsking] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<MessageKey | null>(null);

  async function go() {
    setAsking(false);
    setPending(true);
    setError(null);
    try {
      await run();
    } catch (err) {
      setError(
        err instanceof ApiRequestError && err.status === 409 ? conflict : "m39.action.failed",
      );
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="space-y-1">
      {asking ? (
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-body-sm text-text-primary">{confirm}</p>
          <Button className="min-h-11" onClick={() => void go()}>
            {t("m39.action.confirm")}
          </Button>
          <Button variant="secondary" className="min-h-11" onClick={() => setAsking(false)}>
            {t("common.cancel")}
          </Button>
        </div>
      ) : (
        <Button
          variant="secondary"
          className="min-h-11"
          disabled={!online || pending}
          onClick={() => (confirm ? setAsking(true) : void go())}
        >
          {pending ? t("m39.action.saving") : label}
        </Button>
      )}
      {!online && <p className="text-body-sm text-text-secondary">{t("m39.action.offline")}</p>}
      {error && (
        <p role="alert" className="text-body-sm text-danger-text">
          {t(error)}
        </p>
      )}
    </div>
  );
}
