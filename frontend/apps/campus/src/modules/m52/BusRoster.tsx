import { TransferList } from "./TransferList";
import { PickupChanges } from "../m52/PickupChanges";
import { TripClearance } from "./TripClearance";
import { CrewChecklist } from "./CrewChecklist";
import { BoardingEventSchema, type BoardingEvent } from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import {
  useLeaderReview,
  useLeaderAction,
  useBusDuties,
  useRecordBoardingScan,
  useThisDeviceId,
} from "@nexus/services";
import { Button, EmptyState } from "@nexus/ui-core";
import { useEffect, useState } from "react";
import { TimeQueryState } from "../m49/StaffPicker";
import { useRuntime } from "../../app/TenantRuntime";
import { todayIsoDate, m52ErrorKey } from "./actionError";

export function BusRoster() {
  const t = useText();
  const { timeZone } = useRuntime();
  const [day, setDay] = useState(() => todayIsoDate(timeZone));
  useEffect(() => {
    const timer = setInterval(() => setDay(todayIsoDate(timeZone)), 30000);
    return () => clearInterval(timer);
  }, [timeZone]);
  const query = useBusDuties();
  const deviceId = useThisDeviceId();
  const scan = useRecordBoardingScan();
  const [notice, show] = useState<MessageKey>();
  const [pending, queue] = useState<Record<string, BoardingEvent[]>>({});
  if (!query.data || query.isError) return <TimeQueryState query={query} />;
  const today = query.data.items.filter((row) => row.date === day);
  if (!today.length) return <EmptyState title={t("m52.duty.empty")} />;
  return (
    <section className="space-y-4">
      <h2 className="text-section-title">{t("m52.duty.mine")}</h2>
      <PickupChanges desk="bus" />
      {!deviceId && <p>{t("m52.scan.record.deviceRequired")}</p>}
      <p role="status">{notice && t(notice)}</p>
      {today.map((trip) => (
        <article key={trip.id} className="space-y-3">
          <h3 className="font-semibold">{trip.route}</h3>
          {!trip.completed && <CrewChecklist trip={trip} />}
          {(trip.running || trip.completed) && (
            <>
              {" "}
              <TransferList id={trip.id} />{" "}
              <TripClearance id={trip.id} completed={!!trip.completed} />
            </>
          )}
          {trip.running && <Review id={trip.id} deviceId={deviceId} />}
          {trip.riders.map(({ learnerId, name, stopId, stop, marks }) => {
            const key = JSON.stringify([trip.id, learnerId]);
            const waiting = (pending[key] ?? []).filter(
              (event) => !marks.some((m) => m.event === event),
            );
            const events = [...waiting, ...marks.map((x) => x.event)];
            return (
              <div className="space-y-2 rounded-md border p-3" key={key}>
                <h4>
                  {name} — {stop}
                </h4>
                {marks.map((m, i) => (
                  <p key={i}>
                    {t("m52.duty.by", { event: t(`m52.scan.event.${m.event}`), name: m.staffName })}
                  </p>
                ))}
                {waiting.map((event) => (
                  <p key={event}>
                    {t(`m52.scan.event.${event}`)} · {t("m52.scan.queued")}
                  </p>
                ))}
                {trip.running && (
                  <div className="flex flex-wrap gap-2">
                    {BoardingEventSchema.options.map((event) => (
                      <Button
                        key={event}
                        className="min-h-11"
                        variant="secondary"
                        disabled={
                          !deviceId ||
                          scan.isPending ||
                          events.includes(event) ||
                          events.includes("absent") ||
                          (event === "absent" && events.length > 0)
                        }
                        onClick={async () => {
                          if (!deviceId) return;
                          try {
                            const result = await scan.mutateAsync({
                              assignedDuty: true,
                              tripId: trip.id,
                              learnerId,
                              stopId,
                              event,
                              method: "manual",
                              clientId: crypto.randomUUID(),
                              deviceId,
                              at: new Date().toISOString(),
                            });
                            if (result.queued)
                              queue((old) => ({ ...old, [key]: [...waiting, event] }));
                            show(result.queued ? "m52.scan.queued" : "m52.scan.recorded");
                          } catch (error) {
                            show(m52ErrorKey(error, { allowOffline: true }));
                          }
                        }}
                      >
                        {t(`m52.scan.event.${event}`)}
                      </Button>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </article>
      ))}
    </section>
  );
}

function Review({ id, deviceId }: { readonly id: string; readonly deviceId: string | null }) {
  const t = useText();
  const query = useLeaderReview(id);
  const confirm = useLeaderAction();
  if (query.isError || !query.data) return <TimeQueryState query={query} />;
  if (!query.data.items.length) return null;
  return (
    <section className="space-y-2">
      <h4>{t("m52.leader.title")}</h4>
      {query.data.items.map((mark) => (
        <Button
          key={mark.id}
          disabled={!deviceId || confirm.isPending}
          onClick={() => {
            if (deviceId) confirm.mutate({ markId: mark.id, deviceId });
          }}
        >
          {t("m52.leader.confirm", { event: t(`m52.scan.event.${mark.event}`), name: mark.name })}
        </Button>
      ))}
      {confirm.isError && <p role="alert">{t(m52ErrorKey(confirm.error))}</p>}
    </section>
  );
}
