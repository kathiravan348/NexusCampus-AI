import type { TransportRoute } from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { Button, Input } from "@nexus/ui-core";

export interface DraftStop {
  readonly id: string;
  readonly name: string;
  readonly scheduledTime: string;
  readonly latitude: number;
  readonly longitude: number;
}

export const blankStop = (): DraftStop => ({
  id: globalThis.crypto.randomUUID(),
  name: "",
  scheduledTime: "",
  latitude: 0,
  longitude: 0,
});

export function initialStops(route?: TransportRoute): DraftStop[] {
  if (!route) return [blankStop(), blankStop()];
  return [...route.stops]
    .sort((a, b) => a.order - b.order)
    .map(({ id, name, scheduledTime, latitude, longitude }) => ({
      id,
      name,
      scheduledTime,
      latitude,
      longitude,
    }));
}

/** Ordered stop-list editor with add / remove / move up / move down controls for a transport route. */
export function RouteStopsEditor({
  stops,
  onChange,
  error,
}: {
  readonly stops: readonly DraftStop[];
  readonly onChange: (next: DraftStop[]) => void;
  readonly error?: MessageKey;
}) {
  const t = useText();

  const updateStop = (id: string, patch: Partial<Pick<DraftStop, "name" | "scheduledTime">>) =>
    onChange(stops.map((s) => (s.id === id ? { ...s, ...patch } : s)));

  const moveStop = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= stops.length) return;
    const next = [...stops];
    [next[index], next[target]] = [next[target]!, next[index]!];
    onChange(next);
  };

  return (
    <fieldset className="space-y-2">
      <legend className="text-body-sm font-medium text-text-primary">{t("m52.route.stops")}</legend>
      {stops.map((stop, index) => (
        <div key={stop.id} className="space-y-2 rounded-md border border-border-default p-2.5">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_8rem]">
            <Input
              label={`${t("m52.route.stopName")} ${index + 1}`}
              value={stop.name}
              required
              maxLength={80}
              className="min-h-11"
              onChange={(e) => updateStop(stop.id, { name: e.target.value })}
            />
            <Input
              type="time"
              label={`${t("m52.route.stopTime")} ${index + 1}`}
              value={stop.scheduledTime}
              required
              className="min-h-11"
              onChange={(e) => updateStop(stop.id, { scheduledTime: e.target.value })}
            />
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="secondary"
              size="sm"
              className="min-h-11"
              disabled={index === 0}
              onClick={() => moveStop(index, -1)}
            >
              {t("m52.route.moveUp")}
            </Button>
            <Button
              variant="secondary"
              size="sm"
              className="min-h-11"
              disabled={index === stops.length - 1}
              onClick={() => moveStop(index, 1)}
            >
              {t("m52.route.moveDown")}
            </Button>
            {stops.length > 2 && (
              <Button
                variant="secondary"
                size="sm"
                className="min-h-11"
                onClick={() => onChange(stops.filter((s) => s.id !== stop.id))}
              >
                {t("m52.route.removeStop")}
              </Button>
            )}
          </div>
        </div>
      ))}
      {stops.length < 60 && (
        <Button
          variant="secondary"
          className="min-h-11"
          onClick={() => onChange([...stops, blankStop()])}
        >
          {t("m52.route.addStop")}
        </Button>
      )}
      {error && (
        <p role="alert" className="text-body-sm text-danger-text">
          {t(error)}
        </p>
      )}
    </fieldset>
  );
}
