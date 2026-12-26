import { RouteDirectionSchema, type RouteDirection, type TransportRoute } from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useTransportRoutes } from "@nexus/services";
import { Badge, Button, EmptyState, Select, Switch } from "@nexus/ui-core";
import { useState } from "react";
import { useOnline } from "../../app/RouteGuard";
import { camel } from "../m38/SupportPlanList";
import { TimeQueryState } from "../m49/StaffPicker";
import { RouteDialog } from "./RouteDialog";
import { StopLocations } from "./StopLocations";

export const card = "min-w-0 space-y-2 break-words rounded-lg border border-border-default p-3";

export function FormStatus({
  online,
  error,
}: {
  readonly online: boolean;
  readonly error: MessageKey | null;
}) {
  const t = useText();
  return (
    <>
      {!online && <p className="text-body-sm text-text-secondary">{t("m52.action.offline")}</p>}
      {error && (
        <p role="alert" className="text-body-sm text-danger-text">
          {t(error)}
        </p>
      )}
    </>
  );
}

export function DialogFooter({
  busy,
  disabled = false,
  cancelLabel,
  submitLabel,
  submitVariant = "primary",
  onCancel,
  onSubmitClick,
}: {
  readonly busy: boolean;
  readonly disabled?: boolean;
  readonly cancelLabel: string;
  readonly submitLabel: string;
  readonly submitVariant?: "primary" | "danger";
  readonly onCancel: () => void;
  readonly onSubmitClick?: () => void;
}) {
  return (
    <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
      <Button variant="secondary" className="min-h-11" disabled={busy} onClick={onCancel}>
        {cancelLabel}
      </Button>
      <Button
        type={onSubmitClick ? "button" : "submit"}
        variant={submitVariant}
        className="min-h-11"
        disabled={disabled || busy}
        onClick={onSubmitClick}
      >
        {submitLabel}
      </Button>
    </div>
  );
}

/** Transport routes and ordered stops (M52, `m52.transport.read`). Coordinates are never shown. */
export function RoutesTab({ canManage }: { readonly canManage: boolean }) {
  const t = useText();
  const online = useOnline();
  const [direction, setDirection] = useState<RouteDirection | "">("");
  const [includeInactive, setIncludeInactive] = useState(false);
  const [selectedRouteId, setSelectedRouteId] = useState<string | null>(null);
  const [notice, setNotice] = useState<MessageKey | null>(null);

  const routes = useTransportRoutes({
    ...(direction === "" ? {} : { direction }),
    ...(canManage && includeInactive ? {} : { active: true }),
  });

  const options = [
    { value: "", label: t("m52.filter.allDirections") },
    ...RouteDirectionSchema.options.map((value) => ({
      value,
      label: t(`m52.direction.${camel(value)}`),
    })),
  ];

  const sorted = routes.data
    ? [...routes.data.items].sort((a, b) => a.code.localeCompare(b.code))
    : null;

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-section-title font-semibold">{t("m52.tab.routes")}</h2>
        {canManage && (
          <div className="flex flex-wrap items-center gap-2">
            <RouteDialog onNotice={setNotice} />
            {!online && (
              <p className="text-body-sm text-text-secondary">{t("m52.action.offline")}</p>
            )}
          </div>
        )}
      </div>
      <div aria-live="polite" aria-atomic="true">
        {notice && (
          <p role="status" className="text-body-sm text-text-primary">
            {t(notice)}
          </p>
        )}
      </div>
      {canManage && <StopLocations onNotice={setNotice} />}
      <div className="flex flex-wrap items-end gap-4">
        <div className="min-w-48 max-w-xs flex-1">
          <Select
            label={t("m52.filter.direction")}
            options={options}
            value={direction}
            onChange={(event) => {
              setDirection(event.target.value as RouteDirection | "");
              setSelectedRouteId(null);
            }}
          />
        </div>
        {canManage && (
          <div className="flex min-h-11 items-center">
            <Switch
              label={t("m52.filter.includeInactive")}
              checked={includeInactive}
              onCheckedChange={setIncludeInactive}
            />
          </div>
        )}
      </div>
      {!sorted ? (
        <TimeQueryState query={routes} />
      ) : sorted.length === 0 ? (
        <EmptyState title={t("common.empty")} />
      ) : (
        <ul aria-label={t("m52.tab.routes")} className="space-y-3">
          {sorted.map((route) => {
            const selected = selectedRouteId === route.id;
            return (
              <RouteCard
                key={route.id}
                route={route}
                canManage={canManage}
                selected={selected}
                onToggle={() => setSelectedRouteId(selected ? null : route.id)}
                onNotice={setNotice}
              />
            );
          })}
        </ul>
      )}
    </section>
  );
}

function RouteCard({
  route,
  canManage,
  selected,
  onToggle,
  onNotice,
}: {
  readonly route: TransportRoute;
  readonly canManage: boolean;
  readonly selected: boolean;
  readonly onToggle: () => void;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const orderedStops = [...route.stops].sort((a, b) => a.order - b.order);

  return (
    <li className={card}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-semibold text-text-primary">
              {route.code} — {route.name}
            </h3>
            <Badge tone="neutral">{t(`m52.direction.${camel(route.direction)}`)}</Badge>
            {canManage && !route.active && <Badge tone="warning">{t("m52.badge.inactive")}</Badge>}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canManage && <RouteDialog route={route} onNotice={onNotice} />}
          <Button
            type="button"
            variant="secondary"
            size="sm"
            className="min-h-11"
            aria-expanded={selected}
            onClick={onToggle}
          >
            {t(selected ? "m52.route.hideStops" : "m52.route.showStops")}
          </Button>
        </div>
      </div>
      {selected && (
        <ol aria-label={t("m52.route.stopsHeading")} className="list-decimal space-y-1 ps-5 pt-1">
          {orderedStops.map((stop) => (
            <li
              key={stop.id}
              className="flex flex-wrap items-baseline justify-between gap-2 text-body-sm"
            >
              <span className="text-text-primary">{stop.name}</span>
              <span className="text-text-secondary">{stop.scheduledTime}</span>
            </li>
          ))}
        </ol>
      )}
    </li>
  );
}
