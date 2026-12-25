import { DailyTripsInputSchema, type TransportTrip } from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import {
  useDriverAssignments,
  useMe,
  useScheduleTrips,
  useTransportRoutes,
  useVehicles,
} from "@nexus/services";
import { Button, Input, Modal, Select } from "@nexus/ui-core";
import { useState } from "react";
import { useOnline } from "../../app/RouteGuard";
import { useRuntime } from "../../app/TenantRuntime";
import { useM49StaffName } from "../m49/StaffPicker";
import { m52ErrorKey, todayIsoDate } from "./actionError";

export function DailyTripsDialog({ trip }: { readonly trip?: TransportTrip }) {
  const t = useText();
  const online = useOnline();
  const [open, setOpen] = useState(false);
  const title = t(trip ? "m52.daily.change" : "m52.daily.create");
  return (
    <Modal
      title={title}
      description={t(trip ? "m52.daily.spare" : "m52.daily.help")}
      open={open}
      onOpenChange={setOpen}
      trigger={
        <Button variant={trip ? "secondary" : "primary"} disabled={!online} className="min-h-11">
          {title}
        </Button>
      }
    >
      {open && <ScheduleForm trip={trip} title={title} />}
    </Modal>
  );
}

function ScheduleForm({
  trip,
  title,
}: {
  readonly trip: TransportTrip | undefined;
  readonly title: string;
}) {
  const t = useText();
  const online = useOnline();
  const routes = useTransportRoutes();
  const vehicles = useVehicles();
  const assignments = useDriverAssignments();
  const me = useMe();
  const staffName = useM49StaffName();
  const { timeZone } = useRuntime();
  const [startsOn, start] = useState(() => trip?.date ?? todayIsoDate(timeZone));
  const [endsOn, end] = useState(startsOn);
  const [routeId, route] = useState(trip?.routeId ?? "");
  const [vehicleId, bus] = useState(trip?.vehicleId ?? "");
  const [driverStaffProfileId, driver] = useState("");
  const save = useScheduleTrips();
  const drivers = new Set((assignments.data?.items ?? []).map((x) => x.driverStaffProfileId));
  for (const p of me.data?.roleProfiles ?? [])
    if (p.kind === "staff" && p.status === "active") drivers.add(p.id);
  const parsed = DailyTripsInputSchema.safeParse({
    startsOn,
    endsOn,
    routeId,
    vehicleId,
    driverStaffProfileId,
    replaceTripId: trip?.id ?? null,
  });
  if (save.data) return <p role="status">{t("m52.daily.result", { ...save.data })}</p>;
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (parsed.success && online && !save.isPending) save.mutate(parsed.data);
      }}
    >
      {!trip && (
        <>
          <Select
            label={t("m52.stopAssignment.route")}
            value={routeId}
            onChange={(e) => route(e.target.value)}
            options={[
              { value: "", label: t("m52.stopAssignment.route") },
              ...(routes.data?.items ?? [])
                .filter((x) => x.active)
                .map((x) => ({ value: x.id, label: x.code + " — " + x.name })),
            ]}
          />
          <Input
            type="date"
            label={t("m52.driverAssignment.validFrom")}
            value={startsOn}
            onChange={(e) => {
              start(e.target.value);
              end(e.target.value);
            }}
          />
          <Input
            type="date"
            min={startsOn}
            label={t("m52.driverAssignment.validTo")}
            value={endsOn}
            onChange={(e) => end(e.target.value)}
          />
        </>
      )}
      <Select
        label={t("m52.daily.bus")}
        value={vehicleId}
        onChange={(e) => bus(e.target.value)}
        options={[
          { value: "", label: t("m52.daily.bus") },
          ...(vehicles.data?.items ?? [])
            .filter((x) => x.active)
            .map((x) => ({ value: x.id, label: x.plate })),
        ]}
      />
      <Select
        label={t("m52.driverAssignment.driver")}
        value={driverStaffProfileId}
        onChange={(e) => driver(e.target.value)}
        options={[
          { value: "", label: t("m52.driverAssignment.driver") },
          ...[...drivers].map((id, i) => ({ value: id, label: staffName(id, i) })),
        ]}
      />
      {!parsed.success && parsed.error.issues.some((x) => x.path[0] === "endsOn") && (
        <p role="alert">{t("m52.daily.help")}</p>
      )}
      {save.isError && (
        <p role="alert">{t(m52ErrorKey(save.error, { conflictKey: "m52.daily.conflict" }))}</p>
      )}
      <Button type="submit" disabled={!online || save.isPending || !parsed.success}>
        {save.isPending ? t("m52.action.saving") : title}
      </Button>
    </form>
  );
}
