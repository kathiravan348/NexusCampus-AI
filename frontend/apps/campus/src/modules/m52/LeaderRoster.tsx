import { useText, type MessageKey } from "@nexus/i18n";
import { useLeaderLists, useProposeBoarding } from "@nexus/services";
import { Button, EmptyState } from "@nexus/ui-core";
import { useState, useEffect } from "react";
import { useRuntime } from "../../app/TenantRuntime";
import { TimeQueryState } from "../m49/StaffPicker";
import { todayIsoDate, m52ErrorKey } from "./actionError";
export function LeaderRoster() {
  const t = useText();
  const { timeZone } = useRuntime();
  const [day, setDay] = useState(() => todayIsoDate(timeZone));
  useEffect(() => {
    const timer = setInterval(() => setDay(todayIsoDate(timeZone)), 30000);
    return () => clearInterval(timer);
  }, [timeZone]);
  const query = useLeaderLists();
  const send = useProposeBoarding();
  const [notice, show] = useState<MessageKey>();
  const [queued, setQueued] = useState<string[]>([]);
  if (!query.data || query.isError) return <TimeQueryState query={query} />;
  const trips = query.data.items.filter((x) => x.date === day);
  if (!trips.length) return <EmptyState title={t("m52.leader.empty")} />;
  return (
    <section className="space-y-3">
      <h2>{t("m52.leader.title")}</h2>
      <p>{t("m52.leader.wait")}</p>
      <p role="status">{notice && t(notice)}</p>
      {trips.map((trip) => (
        <ul key={trip.id}>
          {trip.riders.map((rider) => (
            <li className="space-y-2 border-b py-3" key={rider.id}>
              <h3>
                {rider.name} — {rider.stop}
              </h3>
              <div className="flex flex-wrap gap-2">
                {(["boarded", "alighted"] as const).map((event) => {
                  const key = JSON.stringify([trip.id, rider.id, event]);
                  const sent = rider.events.includes(event) || queued.includes(key);
                  return (
                    <Button
                      key={event}
                      className="min-h-11"
                      aria-pressed={sent}
                      variant={sent ? "primary" : "secondary"}
                      disabled={sent || send.isPending}
                      onClick={async () => {
                        try {
                          const result = await send.mutateAsync({
                            tripId: trip.id,
                            riderId: rider.id,
                            event,
                            at: new Date().toISOString(),
                            clientId: crypto.randomUUID(),
                          });
                          if (result.queued) setQueued((old) => [...old, key]);
                          show(result.queued ? "m52.scan.queued" : "m52.leader.sent");
                        } catch (error) {
                          show(m52ErrorKey(error, { allowOffline: true }));
                        }
                      }}
                    >
                      {t(`m52.scan.event.${event}`)}
                    </Button>
                  );
                })}
              </div>
            </li>
          ))}
        </ul>
      ))}
    </section>
  );
}
