import { hasLocation, type TransportRoute } from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useTransportRoutes } from "@nexus/services";
import { Banner } from "@nexus/ui-core";
import { RouteDialog } from "./RouteDialog";

/** Stops nobody has placed yet (saved at 0, 0). They are left out of the map, nearest stop and arrival times. */
export function StopLocations({ onNotice }: { readonly onNotice: (key: MessageKey) => void }) {
  const t = useText();
  const routes = useTransportRoutes({ active: true });
  const open = (routes.data?.items ?? [])
    .map((route) => ({ route, stops: route.stops.filter((stop) => !hasLocation(stop)) }))
    .filter((row) => row.stops.length > 0);
  if (!open.length) return null;
  const count = open.reduce((sum, row) => sum + row.stops.length, 0);
  return (
    <Banner tone="warning" title={t("m52.place.missing", { count })}>
      <p>{t("m52.place.missingHelp")}</p>
      <ul className="space-y-2 pt-2">
        {open.map((row) => (
          <Missing key={row.route.id} {...row} onNotice={onNotice} />
        ))}
      </ul>
    </Banner>
  );
}

function Missing({
  route,
  stops,
  onNotice,
}: {
  readonly route: TransportRoute;
  readonly stops: TransportRoute["stops"];
  readonly onNotice: (key: MessageKey) => void;
}) {
  return (
    <li className="flex flex-wrap items-center justify-between gap-2">
      <span className="min-w-0 break-words">
        {route.code} — {stops.map((stop) => stop.name).join(" · ")}
      </span>
      <RouteDialog route={route} onNotice={onNotice} />
    </li>
  );
}
