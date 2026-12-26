import {
  TripBusTravelPlanInputSchema,
  type DriverRole,
  type TravelStopKind,
  type TripBusTravel,
  type TripTravelView,
} from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useEntitlements, useSaveBusTravelPlan, useVehicles } from "@nexus/services";
import { Button, Input, Modal, Select } from "@nexus/ui-core";
import { useState, type FormEvent } from "react";
import { useOnline } from "../../app/RouteGuard";
import { camel } from "../m38/SupportPlanList";
import { isoToLocalInput, m66ErrorKey, parseLocalIso, useM66Permission } from "./actionError";
import type { StaffOption } from "./TripDialogs";

const STOP_KINDS: readonly TravelStopKind[] = ["rest", "meal", "driver_change"];
const ROLES: readonly DriverRole[] = ["primary", "relief"];

interface StopDraft {
  kind: TravelStopKind;
  place: string;
  at: string;
  minutes: string;
  count: boolean;
}
interface DriverDraft {
  role: DriverRole;
  staffId: string;
  from: string;
  to: string;
}

/** School vehicles come from M52; without that module or right the bus keeps the vehicle it has. */
function VehicleSelect({
  bus,
  value,
  onChange,
}: {
  readonly bus: TripBusTravel;
  readonly value: string;
  readonly onChange: (id: string) => void;
}) {
  const t = useText();
  const vehicles = useVehicles({ active: true });
  const items = (vehicles.data?.items ?? []).filter((v) => v.seats >= bus.seats);
  const options = items.map((v) => ({
    value: v.id,
    label: t("m66.travel.vehicleOption", { plate: v.plate, seats: v.seats }),
  }));
  if (bus.vehicleId && !items.some((v) => v.id === bus.vehicleId))
    options.push({ value: bus.vehicleId, label: bus.ownVehiclePlate ?? bus.label });
  return (
    <Select
      label={t("m66.travel.vehicleLabel")}
      className="min-h-11"
      options={[{ value: "", label: t("m66.travel.noVehicle") }, ...options]}
      value={value}
      onChange={(e) => onChange(e.target.value)}
    />
  );
}

/** Dialog for one bus's school vehicle, rest stops and driving periods (NEX-835, D333 (5)). */
export function BusTravelDialog({
  view,
  bus,
  staffOptions,
  onNotice,
}: {
  readonly view: TripTravelView;
  readonly bus: TripBusTravel;
  readonly staffOptions: readonly StaffOption[];
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const online = useOnline();
  const entitlements = useEntitlements();
  const readsVehicles = useM66Permission("m52.transport.read");
  const save = useSaveBusTravelPlan(view.tripId);
  const [open, setOpen] = useState(false);
  const [vehicleId, setVehicleId] = useState("");
  const [phone, setPhone] = useState("");
  const [stops, setStops] = useState<readonly StopDraft[]>([]);
  const [drivers, setDrivers] = useState<readonly DriverDraft[]>([]);
  const [error, setError] = useState<MessageKey | null>(null);

  if (!view.canManage) return null;
  const picksVehicle =
    !bus.isHired &&
    readsVehicles &&
    (entitlements.data?.items.some((e) => e.moduleId === "M52" && e.enabled) ?? false);

  const staff = new Map(staffOptions.map((o) => [o.id, o.label]));
  for (const d of bus.drivers)
    if (d.staffProfileId && d.driverName) staff.set(d.staffProfileId, d.driverName);
  const driverOptions = [
    { value: "", label: t(bus.isHired ? "m66.travel.hiredDriver" : "m66.travel.pickDriver") },
    ...[...staff].map(([value, label]) => ({ value, label })),
  ];

  function openDialog() {
    setVehicleId(bus.vehicleId ?? "");
    setPhone(bus.schoolPhone ?? "");
    setStops(
      bus.stops.map((s) => ({
        kind: s.kind,
        place: s.place,
        at: isoToLocalInput(s.plannedAt),
        minutes: String(s.minutes),
        count: s.checkpointId !== null,
      })),
    );
    setDrivers(
      bus.drivers.map((d) => ({
        role: d.role,
        staffId: d.staffProfileId ?? "",
        from: isoToLocalInput(d.startsAt),
        to: isoToLocalInput(d.endsAt),
      })),
    );
    setError(null);
    setOpen(true);
  }

  const setStop = (at: number, change: Partial<StopDraft>) =>
    setStops((rows) => rows.map((row, i) => (i === at ? { ...row, ...change } : row)));
  const setDriver = (at: number, change: Partial<DriverDraft>) =>
    setDrivers((rows) => rows.map((row, i) => (i === at ? { ...row, ...change } : row)));

  async function submit(e: FormEvent) {
    e.preventDefault();
    const body = TripBusTravelPlanInputSchema.safeParse({
      tripVersion: view.tripVersion,
      ...(picksVehicle ? { vehicleId: vehicleId || null } : {}),
      ...(phone.trim() ? { schoolPhone: phone.trim() } : {}),
      stops: stops
        .map((s) => ({
          kind: s.kind,
          place: s.place,
          plannedAt: parseLocalIso(s.at),
          minutes: Number(s.minutes),
          createCheckpoint: s.count,
        }))
        .sort((a, b) => Date.parse(a.plannedAt ?? "") - Date.parse(b.plannedAt ?? "")),
      drivers: drivers.map((d) => ({
        role: d.role,
        staffProfileId: d.staffId || null,
        startsAt: parseLocalIso(d.from),
        endsAt: parseLocalIso(d.to),
      })),
    });
    if (!body.success || (!bus.isHired && drivers.some((d) => !d.staffId))) {
      setError("m66.travel.planInvalid");
      return;
    }
    setError(null);
    try {
      await save.mutateAsync({ busId: bus.busId, body: body.data });
      setOpen(false);
      onNotice("m66.travel.planSaved");
    } catch (err) {
      setError(m66ErrorKey(err, { conflictKey: "m66.travel.planConflict" }));
    }
  }

  const rowClass = "space-y-2 rounded-md border border-border-default p-3";
  const secondary = { type: "button", variant: "secondary", size: "sm" } as const;
  return (
    <>
      <Button {...secondary} className="min-h-11" disabled={!online} onClick={openDialog}>
        {t("m66.travel.planButton")}
      </Button>
      <Modal
        open={open}
        onOpenChange={setOpen}
        title={t("m66.travel.planDialogTitle", { bus: bus.label })}
        size="lg"
      >
        <form noValidate onSubmit={(e) => void submit(e)} className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            {picksVehicle && <VehicleSelect bus={bus} value={vehicleId} onChange={setVehicleId} />}
            <Input
              label={t("m66.travel.schoolPhoneLabel")}
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
            />
          </div>
          {stops.map((s, i) => (
            <fieldset key={i} className={rowClass}>
              <legend className="text-body-sm font-medium text-text-primary">
                {t("m66.travel.stopNumber", { number: i + 1 })}
              </legend>
              <div className="grid gap-2 sm:grid-cols-2">
                <Select
                  label={t("m66.travel.stopKindLabel")}
                  className="min-h-11"
                  options={STOP_KINDS.map((k) => ({
                    value: k,
                    label: t(`m66.travel.stopKind.${camel(k)}` as MessageKey),
                  }))}
                  value={s.kind}
                  onChange={(e) => setStop(i, { kind: e.target.value as TravelStopKind })}
                />
                <Input
                  label={t("m66.travel.stopPlaceLabel")}
                  maxLength={100}
                  value={s.place}
                  onChange={(e) => setStop(i, { place: e.target.value })}
                />
                <Input
                  type="datetime-local"
                  label={t("m66.travel.stopTimeLabel")}
                  value={s.at}
                  onChange={(e) => setStop(i, { at: e.target.value })}
                />
                <Input
                  type="number"
                  min={5}
                  max={480}
                  label={t("m66.travel.stopMinutesLabel")}
                  value={s.minutes}
                  onChange={(e) => setStop(i, { minutes: e.target.value })}
                />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="flex min-h-11 items-center gap-2 text-body-sm text-text-primary">
                  <input
                    type="checkbox"
                    checked={s.count}
                    onChange={(e) => setStop(i, { count: e.target.checked })}
                  />
                  <span>{t("m66.travel.countHere")}</span>
                </label>
                <Button
                  {...secondary}
                  className="min-h-11"
                  onClick={() => setStops((rows) => rows.filter((_, at) => at !== i))}
                >
                  {t("m66.travel.removeStop")}
                </Button>
              </div>
            </fieldset>
          ))}
          {stops.length < 50 && (
            <Button
              {...secondary}
              className="min-h-11"
              onClick={() =>
                setStops((rows) => [
                  ...rows,
                  {
                    kind: "rest",
                    place: "",
                    at: rows.at(-1)?.at ?? "",
                    minutes: "30",
                    count: true,
                  },
                ])
              }
            >
              {t("m66.travel.addStop")}
            </Button>
          )}
          {drivers.map((d, i) => (
            <fieldset key={i} className={rowClass}>
              <legend className="text-body-sm font-medium text-text-primary">
                {t("m66.travel.driverNumber", { number: i + 1 })}
              </legend>
              <div className="grid gap-2 sm:grid-cols-2">
                <Select
                  label={t("m66.travel.driverRoleLabel")}
                  className="min-h-11"
                  options={ROLES.map((r) => ({ value: r, label: t(`m66.travel.role.${r}`) }))}
                  value={d.role}
                  onChange={(e) => setDriver(i, { role: e.target.value as DriverRole })}
                />
                <Select
                  label={t("m66.travel.driverLabel")}
                  className="min-h-11"
                  options={driverOptions}
                  value={d.staffId}
                  onChange={(e) => setDriver(i, { staffId: e.target.value })}
                />
                <Input
                  type="datetime-local"
                  label={t("m66.travel.driverFromLabel")}
                  value={d.from}
                  onChange={(e) => setDriver(i, { from: e.target.value })}
                />
                <Input
                  type="datetime-local"
                  label={t("m66.travel.driverToLabel")}
                  value={d.to}
                  onChange={(e) => setDriver(i, { to: e.target.value })}
                />
              </div>
              <Button
                {...secondary}
                className="min-h-11"
                onClick={() => setDrivers((rows) => rows.filter((_, at) => at !== i))}
              >
                {t("m66.travel.removeDriver")}
              </Button>
            </fieldset>
          ))}
          {drivers.length < 20 && (
            <Button
              {...secondary}
              className="min-h-11"
              onClick={() =>
                setDrivers((rows) => [
                  ...rows,
                  { role: rows.length ? "relief" : "primary", staffId: "", from: "", to: "" },
                ])
              }
            >
              {t("m66.travel.addDriver")}
            </Button>
          )}
          {error && (
            <p role="alert" className="text-body-sm text-danger-text">
              {t(error)}
            </p>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <Button {...secondary} size="md" className="min-h-11" onClick={() => setOpen(false)}>
              {t("common.cancel")}
            </Button>
            <Button type="submit" className="min-h-11" disabled={!online || save.isPending}>
              {t("common.save")}
            </Button>
          </div>
        </form>
      </Modal>
    </>
  );
}
