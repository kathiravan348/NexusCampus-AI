import type { PhoneOption } from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { ApiRequestError, usePositionPhones } from "@nexus/services";
import { Badge, Button } from "@nexus/ui-core";
import { useEffect, useRef, useState } from "react";
import { m52ErrorKey } from "./actionError";

const EVERY_MS = 15_000;

type State = "waiting" | "sent" | "standby";

function locate(): Promise<GeolocationPosition> {
  return new Promise((resolve, reject) =>
    navigator.geolocation.getCurrentPosition(resolve, reject, {
      enableHighAccuracy: true,
      maximumAge: 5000,
      timeout: 10_000,
    }),
  );
}

const same = (a: PhoneOption, b: PhoneOption) => a.tripId === b.tripId && a.source === b.source;

/**
 * Sends the bus position from this phone (NEX-846, D311): only after the driver or staff member starts it, only while
 * this screen is open and in front, and only during their own running trip. It stops by itself when the trip ends.
 */
export function PhoneSharing() {
  const t = useText();
  const { query } = usePositionPhones();
  const [sharing, setSharing] = useState<PhoneOption>();
  const [ended, setEnded] = useState<MessageKey>();
  const options = query.data?.items ?? [];
  if (!sharing && !options.length && !ended) return null;
  return (
    <section className="space-y-2 rounded-md border p-3">
      <h2 className="text-section-title">{t("m52.phone.title")}</h2>
      <p className="text-body-sm text-text-secondary">{t("m52.phone.help")}</p>
      {sharing ? (
        <Sender
          key={`${sharing.tripId}:${sharing.source}`}
          option={sharing}
          onStop={(reason) => {
            setSharing(undefined);
            setEnded(reason);
            void query.refetch();
          }}
        />
      ) : (
        <>
          {ended && <p role="status">{t(ended)}</p>}
          {options.map((option) => (
            <Button
              key={`${option.tripId}:${option.source}`}
              className="min-h-11"
              onClick={() => {
                setEnded(undefined);
                if ("geolocation" in navigator) setSharing(option);
                else setEnded("m52.phone.unsupported");
              }}
            >
              {t(`m52.phone.start.${option.source}`, { route: option.route })}
            </Button>
          ))}
        </>
      )}
    </section>
  );
}

function Sender({
  option,
  onStop,
}: {
  readonly option: PhoneOption;
  readonly onStop: (reason: MessageKey) => void;
}) {
  const t = useText();
  const { query, send } = usePositionPhones();
  const [state, setState] = useState<State>("waiting");
  const [problem, setProblem] = useState<MessageKey>();
  const live = useRef({ refetch: query.refetch, send: send.mutateAsync, onStop });
  useEffect(() => {
    live.current = { refetch: query.refetch, send: send.mutateAsync, onStop };
  });

  useEffect(() => {
    let stopped = false;
    let busy = false;
    const stop = (reason: MessageKey) => {
      if (!stopped) live.current.onStop(reason);
      stopped = true;
    };
    const tick = async () => {
      if (stopped || busy || document.visibilityState === "hidden") return;
      busy = true;
      try {
        // Ask first: the trip may have ended, or the main source may be sending again.
        const answer = await live.current.refetch();
        if (stopped) return;
        if (!answer.data || answer.isError) return setProblem("m52.phone.failed");
        const now = answer.data.items.find((row) => same(row, option));
        if (!now) return stop("m52.phone.ended");
        if (!now.available) {
          setProblem(undefined);
          return setState("standby");
        }
        const { coords, timestamp } = await locate();
        if (stopped) return;
        const speed = coords.speed === null || Number.isNaN(coords.speed) ? null : coords.speed;
        const receipt = await live.current.send({
          tripId: option.tripId,
          vehicleId: option.vehicleId,
          source: option.source,
          at: new Date(timestamp).toISOString(),
          latitude: coords.latitude,
          longitude: coords.longitude,
          speedKph: speed === null ? null : Math.min(200, Math.max(0, speed * 3.6)),
        });
        if (stopped) return;
        setProblem(undefined);
        setState(receipt.accepted ? "sent" : "waiting");
      } catch (error) {
        if (stopped) return;
        if (typeof (error as { code?: unknown }).code === "number") {
          if ((error as GeolocationPositionError).code === 1) return stop("m52.phone.denied");
          setProblem("m52.phone.noFix");
        } else if (error instanceof ApiRequestError && error.status === 409) {
          setProblem("m52.phone.clock");
        } else if (error instanceof ApiRequestError && error.status === 404) {
          setState("waiting"); // the next round tells whether the trip ended or another source took over
        } else {
          setProblem(m52ErrorKey(error, { allowOffline: true }));
        }
      } finally {
        busy = false;
      }
    };
    void tick();
    const timer = setInterval(() => void tick(), EVERY_MS);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [option]);

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2" role="status">
        <Badge tone={state === "standby" ? "neutral" : "success"}>
          {t(state === "standby" ? "m52.phone.standby" : "m52.phone.on")}
        </Badge>
        <span>{option.route}</span>
        {state === "sent" && !problem && <span>{t("m52.phone.sent")}</span>}
      </div>
      {problem && <p role="alert">{t(problem)}</p>}
      <Button className="min-h-11" variant="secondary" onClick={() => onStop("m52.phone.stopped")}>
        {t("m52.phone.stop")}
      </Button>
    </div>
  );
}
