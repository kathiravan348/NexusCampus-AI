import { useText } from "@nexus/i18n";
import { useClearance, useInspectBus } from "@nexus/services";
import { Button } from "@nexus/ui-core";
import { useEffect } from "react";
import { useOnline } from "../../app/RouteGuard";
import { TimeQueryState } from "../m49/StaffPicker";
import { m52ErrorKey } from "./actionError";

export function TripClearance({
  id,
  completed,
}: {
  readonly id: string;
  readonly completed: boolean;
}) {
  const t = useText();
  const online = useOnline();
  const state = useClearance(id);
  const inspect = useInspectBus();
  const { refetch } = state;
  useEffect(() => {
    if (!online) return;
    const timer = setInterval(() => void refetch(), 15000);
    return () => clearInterval(timer);
  }, [online, refetch]);
  if (state.isError || !state.data) return <TimeQueryState query={state} />;
  const { remaining, scanCount, cleared } = state.data;
  const queued =
    inspect.data?.queued &&
    inspect.variables?.scanCount === scanCount &&
    inspect.variables.tripId === id;
  return (
    <section className="space-y-2" aria-live="polite">
      {!online && <p>{t("m52.clear.offline")}</p>}
      {remaining.length > 0 ? (
        <>
          <h4 className="font-semibold">{t("m52.clear.remaining")}</h4>
          <ul>
            {remaining.map((name, i) => (
              <li key={i}>{name}</li>
            ))}
          </ul>
        </>
      ) : cleared && online ? (
        <p>{t("m52.clear.done")}</p>
      ) : completed && !cleared ? (
        <Button
          disabled={inspect.isPending || queued}
          onClick={() =>
            inspect.mutate({
              tripId: id,
              clientId: crypto.randomUUID(),
              at: new Date().toISOString(),
              scanCount,
              inspectedEmpty: true,
            })
          }
        >
          {t("m52.clear.confirm")}
        </Button>
      ) : null}
      {queued && !cleared && <p>{t("m52.clear.waiting")}</p>}
      {inspect.isError && (
        <p role="alert">{t(m52ErrorKey(inspect.error, { allowOffline: true }))}</p>
      )}
    </section>
  );
}
