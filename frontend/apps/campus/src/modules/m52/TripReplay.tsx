import { hasLocation, type RouteStop } from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import { useTripPath } from "@nexus/services";
import { Button } from "@nexus/ui-core";
import { useEffect, useId, useMemo, useState } from "react";
import { TimeQueryState } from "../m49/StaffPicker";
import { closestStop } from "./closestStop";
import { StopMap, type MapPoint } from "./StopMap";
import { useBusTime } from "./useBusTime";

const STEP_MS = 500;

/** Follow a trip again from its recorded positions (NEX-847). For transport managers only. */
export function TripReplay({
  tripId,
  stops,
}: {
  readonly tripId: string;
  readonly stops: readonly RouteStop[];
}) {
  const t = useText();
  const [open, setOpen] = useState(false);
  return (
    <div className="space-y-2">
      <Button
        variant="secondary"
        size="sm"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        {t(open ? "m52.replay.hide" : "m52.replay.show")}
      </Button>
      {open && <Player tripId={tripId} stops={stops} />}
    </div>
  );
}

function Player({
  tripId,
  stops,
}: {
  readonly tripId: string;
  readonly stops: readonly RouteStop[];
}) {
  const t = useText();
  const time = useBusTime();
  const id = useId();
  const path = useTripPath(tripId);
  const [step, setStep] = useState(0);
  const [playing, setPlaying] = useState(false);
  const last = (path.data?.length ?? 0) - 1;
  const running = playing && step < last;

  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => setStep((value) => Math.min(value + 1, last)), STEP_MS);
    return () => clearInterval(timer);
  }, [running, last]);

  const places = useMemo(
    () =>
      stops.filter(hasLocation).map((stop): MapPoint => ({
        id: stop.id,
        name: stop.name,
        mark: String(stop.order),
        tone: "stop",
        latitude: stop.latitude,
        longitude: stop.longitude,
      })),
    [stops],
  );
  if (!path.data) return <TimeQueryState query={path} />;
  const now = path.data[Math.min(step, last)];
  if (!now) return <p className="text-body-sm">{t("m52.trip.noPositions")}</p>;
  const near = closestStop(stops, now.latitude, now.longitude);
  const where = near ? t("m52.trip.nearStop", { stop: near.name }) : t("m52.trip.positionRecorded");
  const text = `${time(now.at)} · ${where}`;
  const bus: MapPoint = {
    id: "bus",
    name: text,
    mark: "•",
    tone: "bus",
    latitude: now.latitude,
    longitude: now.longitude,
  };
  return (
    <div className="space-y-2">
      <StopMap label={t("m52.replay.map")} points={[...places, bus]} />
      <label htmlFor={id} className="text-body-sm text-text-primary">
        {t("m52.replay.position")}
      </label>
      <input
        id={id}
        type="range"
        className="min-h-11 w-full accent-brand-primary"
        min={0}
        max={last}
        value={Math.min(step, last)}
        aria-valuetext={text}
        onChange={(event) => {
          setPlaying(false);
          setStep(Number(event.target.value));
        }}
      />
      <div className="flex flex-wrap items-center gap-2">
        <Button
          size="sm"
          disabled={last < 1}
          onClick={() => {
            if (!running && step >= last) setStep(0);
            setPlaying(!running);
          }}
        >
          {t(running ? "m52.replay.pause" : "m52.replay.play")}
        </Button>
        <span className="text-body-sm text-text-secondary">{text}</span>
      </div>
    </div>
  );
}
