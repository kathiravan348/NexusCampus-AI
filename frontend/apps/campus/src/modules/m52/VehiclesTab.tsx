import type { Vehicle } from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useVehicles } from "@nexus/services";
import { Badge, EmptyState } from "@nexus/ui-core";
import { useState } from "react";
import { useOnline } from "../../app/RouteGuard";
import { useRuntime } from "../../app/TenantRuntime";
import { camel, useCalendarDate } from "../m38/SupportPlanList";
import { dayIn } from "../m41/SessionSchedule";
import { TimeQueryState } from "../m49/StaffPicker";
import { DriverAssignmentDialog } from "./DriverAssignmentDialog";
import { PositionSources } from "./PositionSources";
import { card } from "./RoutesTab";
import { VehicleDialog } from "./VehicleDialog";

/** Transport vehicles in plate order (M52, `m52.transport.read`). */
export function VehiclesTab({ canManage }: { readonly canManage: boolean }) {
  const t = useText();
  const online = useOnline();
  const [notice, setNotice] = useState<MessageKey | null>(null);
  const vehicles = useVehicles();
  const sorted = vehicles.data
    ? [...vehicles.data.items].sort((a, b) => a.plate.localeCompare(b.plate))
    : null;

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-section-title font-semibold">{t("m52.tab.vehicles")}</h2>
        {canManage && (
          <div className="flex flex-wrap items-center gap-2">
            <VehicleDialog onNotice={setNotice} />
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
      {!sorted ? (
        <TimeQueryState query={vehicles} />
      ) : sorted.length === 0 ? (
        <EmptyState title={t("common.empty")} />
      ) : (
        <ul aria-label={t("m52.tab.vehicles")} className="grid gap-3 sm:grid-cols-2">
          {sorted.map((vehicle) => (
            <VehicleCard
              key={vehicle.id}
              vehicle={vehicle}
              canManage={canManage}
              onNotice={setNotice}
            />
          ))}
        </ul>
      )}
    </section>
  );
}

function VehicleCard({
  vehicle,
  canManage,
  onNotice,
}: {
  readonly vehicle: Vehicle;
  readonly canManage: boolean;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const { timeZone } = useRuntime();
  const formatCalDate = useCalendarDate();
  const today = dayIn(timeZone, new Date());
  const expired =
    vehicle.fitnessCertificateExpiresOn !== null && vehicle.fitnessCertificateExpiresOn < today;

  return (
    <li className={card}>
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="font-semibold text-text-primary">{vehicle.plate}</h3>
        <Badge tone="neutral">{t(`m52.vehicle.kind.${camel(vehicle.kind)}`)}</Badge>
        {vehicle.trackerProvider === null && (
          <Badge tone="neutral">{t("m52.vehicle.noTracker")}</Badge>
        )}
        {canManage && !vehicle.active && <Badge tone="warning">{t("m52.badge.inactive")}</Badge>}
      </div>
      <p className="text-body-sm text-text-primary">
        {t("m52.vehicle.seats", { count: vehicle.seats })}
      </p>
      {vehicle.trackerProvider !== null && (
        <p className="text-body-sm text-text-secondary">
          {t("m52.vehicle.tracker", { provider: vehicle.trackerProvider })}
        </p>
      )}
      {vehicle.fitnessCertificateExpiresOn !== null && (
        <div className="flex flex-wrap items-center gap-2 text-body-sm text-text-secondary">
          <span>
            {t("m52.vehicle.fitnessExpires", {
              date: formatCalDate(vehicle.fitnessCertificateExpiresOn),
            })}
          </span>
          {expired && <Badge tone="danger">{t("m52.vehicle.expired")}</Badge>}
        </div>
      )}
      {canManage && (
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <VehicleDialog vehicle={vehicle} onNotice={onNotice} />
          <DriverAssignmentDialog vehicle={vehicle} onNotice={onNotice} />
          {vehicle.active && <PositionSources vehicleId={vehicle.id} plate={vehicle.plate} />}
        </div>
      )}
    </li>
  );
}
