import { getDirection, useText } from "@nexus/i18n";
import { Skeleton } from "@nexus/ui-core";
import type { Map as MapView, Marker } from "maplibre-gl";
import { useEffect, useRef, useState } from "react";
import { useRuntime } from "../../app/TenantRuntime";
import { MAP_FILE, mapInstalled, mapStyle, roundPlace, type Place } from "./mapData";

export interface MapPoint extends Place {
  readonly id: string;
  /** Read by screen readers and shown on hover. */
  readonly name: string;
  /** One or two characters on the marker, such as the stop number. */
  readonly mark: string;
  readonly tone: "stop" | "chosen" | "bus";
}

const TONES: Readonly<Record<MapPoint["tone"], string>> = {
  stop: "bg-bg-surface text-text-primary border-border-strong",
  chosen: "bg-brand-primary text-on-brand border-brand-primary",
  bus: "bg-success-subtle text-success-text border-success",
};

type Library = typeof import("./mapLibrary");
type State = "loading" | "ready" | "none" | "failed";

/**
 * A map from this installation's own data (NEX-875, D315). It only adds to the page: everything it shows or sets is
 * also there as text and typed fields, so a missing map, no connection or no graphics support never blocks the work.
 */
export function StopMap({
  label,
  points,
  onPick,
}: {
  readonly label: string;
  readonly points: readonly MapPoint[];
  readonly onPick?: (place: Place) => void;
}) {
  const t = useText();
  const { locale } = useRuntime();
  const box = useRef<HTMLDivElement>(null);
  const view = useRef<{ library: Library; map: MapView }>();
  const markers = useRef<Marker[]>([]);
  const [state, setState] = useState<State>("loading");
  const latest = useRef({ points, onPick, t });
  useEffect(() => {
    latest.current = { points, onPick, t };
  });

  useEffect(() => {
    const abort = new AbortController();
    let map: MapView | undefined;
    void (async () => {
      if (!(await mapInstalled(abort.signal))) {
        if (!abort.signal.aborted) setState("none");
        return;
      }
      try {
        const [library, { PMTiles }] = await Promise.all([
          import("./mapLibrary"),
          import("pmtiles"),
        ]);
        const area = await new PMTiles(globalThis.location.origin + MAP_FILE).getHeader();
        if (abort.signal.aborted || !box.current) return;
        const css = getComputedStyle(document.documentElement);
        const placed = latest.current.points;
        const say = latest.current.t;
        map = new library.Map({
          container: box.current,
          style: mapStyle((name) => css.getPropertyValue(name).trim(), locale.split("-")[0]!),
          center: placed[0]
            ? [placed[0].longitude, placed[0].latitude]
            : [area.centerLon, area.centerLat],
          zoom: placed.length ? 14 : area.centerZoom || 11,
          attributionControl: false,
          dragRotate: false,
          pitchWithRotate: false,
          locale: {
            "Map.Title": label,
            "NavigationControl.ZoomIn": say("m52.map.zoomIn"),
            "NavigationControl.ZoomOut": say("m52.map.zoomOut"),
          },
        });
        map.addControl(
          new library.NavigationControl({ showCompass: false }),
          getDirection(locale) === "rtl" ? "top-left" : "top-right",
        );
        if (placed.length > 1) {
          const lon = placed.map((p) => p.longitude);
          const lat = placed.map((p) => p.latitude);
          map.fitBounds([Math.min(...lon), Math.min(...lat), Math.max(...lon), Math.max(...lat)], {
            padding: 48,
            maxZoom: 15,
            animate: false,
          });
        }
        map.on("click", ({ lngLat }) => {
          const { lng, lat } = lngLat.wrap();
          latest.current.onPick?.({ latitude: roundPlace(lat), longitude: roundPlace(lng) });
        });
        view.current = { library, map };
        setState("ready");
      } catch {
        if (!abort.signal.aborted) setState("failed");
      }
    })();
    return () => {
      abort.abort();
      view.current = undefined;
      markers.current = [];
      map?.remove();
    };
  }, [label, locale]);

  const shown = JSON.stringify(points);
  useEffect(() => {
    if (state !== "ready" || !view.current) return;
    const { library, map } = view.current;
    for (const marker of markers.current) marker.remove();
    markers.current = (JSON.parse(shown) as MapPoint[]).map((point) => {
      const element = document.createElement("span");
      element.className = `grid size-7 place-items-center rounded-full border-2 text-body-sm font-semibold ${TONES[point.tone]}`;
      element.textContent = point.mark;
      element.title = point.name;
      element.setAttribute("role", "img");
      element.setAttribute("aria-label", point.name);
      return new library.Marker({ element })
        .setLngLat([point.longitude, point.latitude])
        .addTo(map);
    });
  }, [state, shown]);

  if (state === "none" || state === "failed")
    return (
      <p role="status" className="text-body-sm text-text-secondary">
        {t(state === "none" ? "m52.map.none" : "m52.map.failed")}
      </p>
    );
  return (
    <figure className="space-y-1">
      <div className="relative h-72 overflow-hidden rounded-md border border-border-default">
        {state === "loading" && <Skeleton className="absolute inset-0" />}
        <div ref={box} className={onPick ? "h-full cursor-crosshair" : "h-full"} />
      </div>
      <figcaption className="text-body-sm text-text-secondary">
        <a
          className="underline"
          href="https://www.openstreetmap.org/copyright"
          target="_blank"
          rel="noopener noreferrer"
        >
          {t("m52.map.credit")}
        </a>
      </figcaption>
    </figure>
  );
}
