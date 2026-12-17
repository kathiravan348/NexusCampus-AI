import type { Vehicle } from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import { useVehicles } from "@nexus/services";
import { Badge, EmptyState } from "@nexus/ui-core";
import { useRuntime } from "../../app/TenantRuntime";
import { camel, useCalendarDate } from "../m38/SupportPlanList";
import { dayIn } from "../m41/SessionSchedule";
import { TimeQueryState } from "../m49/StaffPicker";
import { card } from "./RoutesTab";

/** Transport vehicles in plate order (M52, `m52.transport.read`). */
export function VehiclesTab({ canManage }: { readonly canManage: boolean }) {
  const t = useText();
  const vehicles = useVehicles();
  const sorted = vehicles.data
    ? [...vehicles.data.items].sort((a, b) => a.plate.localeCompare(b.plate))
    : null;

  return (
    <section className="space-y-3">
      <h2 className="text-section-title font-semibold">{t("m52.tab.vehicles")}</h2>
      {!sorted ? (
        <TimeQueryState query={vehicles} />
      ) : sorted.length === 0 ? (
        <EmptyState title={t("common.empty")} />
      ) : (
        <ul aria-label={t("m52.tab.vehicles")} className="grid gap-3 sm:grid-cols-2">
          {sorted.map((vehicle) => (
            <VehicleCard key={vehicle.id} vehicle={vehicle} canManage={canManage} />
          ))}
        </ul>
      )}
    </section>
  );
}

function VehicleCard({
  vehicle,
  canManage,
}: {
  readonly vehicle: Vehicle;
  readonly canManage: boolean;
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
    </li>
  );
}
