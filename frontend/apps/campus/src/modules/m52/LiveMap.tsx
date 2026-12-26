import type { LiveBus, LiveStop } from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import { useBusMap } from "@nexus/services";
import { Badge, Banner, Button, EmptyState } from "@nexus/ui-core";
import { useMemo, useState } from "react";
import { useOnline } from "../../app/RouteGuard";
import { useM52Permission } from "./actionError";
import { card } from "./RoutesTab";
import { StopMap, type MapPoint } from "./StopMap";
import { useBusTime } from "./useBusTime";

/**
 * Buses on the road now (NEX-847). Transport managers see every bus of their campuses, families only the bus of their
 * own child. Everything on the map is also in the list, so the map is never needed to use the page.
 */
export function LiveMap() {
  const t = useText();
  const online = useOnline();
  const canManage = useM52Permission("m52.transport.manage");
  const query = useBusMap(online);
  const [picked, setPicked] = useState<string | null>(null);
  const buses = useMemo(() => query.data?.items ?? [], [query.data]);
  const chosen = buses.length === 1 ? buses[0] : buses.find((bus) => bus.tripId === picked);
  const points = useMemo(() => mapPoints(buses, chosen), [buses, chosen]);

  if (!online) return <p role="status">{t("m52.live.offline")}</p>;
  if (!query.data)
    return query.isError ? (
      <p role="alert">{t("common.error")}</p>
    ) : (
      <p role="status">{t("common.loading")}</p>
    );
  const attention = canManage ? buses.filter((bus) => bus.silent || bus.late) : [];
  return (
    <section className="space-y-4" aria-label={t("m52.live.title")}>
      <p className="text-body-sm text-text-secondary">{t("m52.live.help")}</p>
      {query.isError && <p role="alert">{t("m52.live.stale")}</p>}
      <div aria-live="polite">
        {attention.length > 0 && (
          <Banner tone="warning" title={t("m52.live.attention", { count: attention.length })}>
            <ul className="space-y-1">
              {attention.map((bus) => (
                <li key={bus.tripId} className="break-words">
                  {bus.route} ({bus.plate}):{" "}
                  {bus.silent
                    ? t("m52.live.silentHelp")
                    : t("m52.live.lateHelp", { minutes: bus.delayMinutes ?? 0 })}
                </li>
              ))}
            </ul>
          </Banner>
        )}
      </div>
      {buses.length === 0 ? (
        <EmptyState title={t("m52.live.empty")} description={t("m52.live.emptyHelp")} />
      ) : (
        <>
          {points.length > 0 && (
            <StopMap key={chosen?.tripId ?? "all"} label={t("m52.live.title")} points={points} />
          )}
          <ul className="grid gap-3 md:grid-cols-2">
            {buses.map((bus) => (
              <BusCard
                key={bus.tripId}
                bus={bus}
                chosen={bus === chosen}
                onChoose={buses.length > 1 ? setPicked : undefined}
              />
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

function mapPoints(buses: readonly LiveBus[], chosen: LiveBus | undefined): MapPoint[] {
  const stops = (chosen?.stops ?? []).map((stop, index): MapPoint => ({
    ...stop,
    mark: String(index + 1),
    tone: "stop",
  }));
  return [
    ...stops,
    ...buses.flatMap((bus): MapPoint[] =>
      bus.latitude === null || bus.longitude === null
        ? []
        : [
            {
              id: bus.tripId,
              name: `${bus.route} (${bus.plate})`,
              mark: bus.plate.slice(-2),
              tone: "bus",
              latitude: bus.latitude,
              longitude: bus.longitude,
            },
          ],
    ),
  ];
}

function BusCard({
  bus,
  chosen,
  onChoose,
}: {
  readonly bus: LiveBus;
  readonly chosen: boolean;
  readonly onChoose: ((tripId: string) => void) | undefined;
}) {
  const t = useText();
  const time = useBusTime();
  return (
    <li className={card}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold text-text-primary">
          {bus.route} ({bus.plate})
        </h3>
        {bus.silent ? (
          <Badge tone="danger">{t("m52.live.silent")}</Badge>
        ) : (
          bus.delayMinutes !== null && (
            <Badge tone={bus.late ? "warning" : "success"}>
              {bus.late
                ? t("m52.trip.delayedBy", { minutes: bus.delayMinutes })
                : t("m52.live.onTime")}
            </Badge>
          )
        )}
      </div>
      <p className="text-body-sm text-text-secondary">
        {bus.at ? t("m52.live.lastSeen", { time: time(bus.at) }) : t("m52.live.neverSeen")}
      </p>
      {bus.stops.length > 0 && (
        <ol className="space-y-1 text-body-sm">
          {bus.stops.map((stop) => (
            <StopRow key={stop.id} stop={stop} />
          ))}
        </ol>
      )}
      {onChoose && (
        <Button
          variant="secondary"
          size="sm"
          aria-pressed={chosen}
          onClick={() => onChoose(bus.tripId)}
        >
          {t("m52.live.choose", { plate: bus.plate })}
        </Button>
      )}
    </li>
  );
}

function StopRow({ stop }: { readonly stop: LiveStop }) {
  const t = useText();
  const time = useBusTime();
  return (
    <li className="flex flex-wrap justify-between gap-2">
      <span className="min-w-0 break-words text-text-primary">{stop.name}</span>
      <span className="text-text-secondary">
        {stop.passed
          ? t("m52.live.passed")
          : stop.arrival
            ? t("m52.live.expected", { time: time(stop.arrival) })
            : t("m52.live.planned", { time: time(stop.scheduled) })}
      </span>
    </li>
  );
}
