import { useText } from "@nexus/i18n";
import { Button, Input } from "@nexus/ui-core";
import type { DraftStop } from "./RouteStopsEditor";
import { StopMap, type MapPoint } from "./StopMap";
import { parsePlace, splitPair } from "./mapData";

type Coordinates = Pick<DraftStop, "latitude" | "longitude">;

/** Where one stop is (NEX-875): two typed fields that always work, and a map when this installation has one. */
export function StopPlace({
  stops,
  index,
  mapOpen,
  onToggleMap,
  onChange,
}: {
  readonly stops: readonly DraftStop[];
  readonly index: number;
  readonly mapOpen: boolean;
  readonly onToggleMap: () => void;
  readonly onChange: (next: Partial<Coordinates>) => void;
}) {
  const t = useText();
  const stop = stops[index]!;
  const number = index + 1;
  const place = parsePlace(stop.latitude, stop.longitude);
  const unset = !stop.latitude.trim() && !stop.longitude.trim();
  const type = (field: keyof Coordinates, text: string) => {
    const pair = splitPair(text);
    onChange(pair ? { latitude: pair[0], longitude: pair[1] } : { [field]: text });
  };
  const points = stops.flatMap((row, i): MapPoint[] => {
    const at = parsePlace(row.latitude, row.longitude);
    if (!at || (!row.latitude.trim() && !row.longitude.trim())) return [];
    const tone = i === index ? "chosen" : "stop";
    return [{ ...at, id: row.id, name: row.name || String(i + 1), mark: String(i + 1), tone }];
  });
  return (
    <div className="space-y-2">
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <Input
          label={t("m52.place.latitude", { number })}
          inputMode="decimal"
          className="min-h-11"
          value={stop.latitude}
          onChange={(e) => type("latitude", e.target.value)}
        />
        <Input
          label={t("m52.place.longitude", { number })}
          inputMode="decimal"
          className="min-h-11"
          value={stop.longitude}
          onChange={(e) => type("longitude", e.target.value)}
        />
      </div>
      {unset && <p className="text-body-sm text-text-secondary">{t("m52.place.unset")}</p>}
      {!place && (
        <p role="alert" className="text-body-sm text-danger-text">
          {t("m52.place.invalid")}
        </p>
      )}
      <Button
        variant="secondary"
        size="sm"
        className="min-h-11"
        aria-expanded={mapOpen}
        onClick={onToggleMap}
      >
        {t(mapOpen ? "m52.place.hideMap" : "m52.place.showMap", { number })}
      </Button>
      {mapOpen && (
        <>
          <p className="text-body-sm text-text-secondary">{t("m52.place.pick", { number })}</p>
          <StopMap
            label={t("m52.place.mapLabel")}
            points={points}
            onPick={(at) =>
              onChange({ latitude: String(at.latitude), longitude: String(at.longitude) })
            }
          />
        </>
      )}
    </div>
  );
}
