import {
  VehicleInputSchema,
  VehicleKindSchema,
  type Vehicle,
  type VehicleKind,
} from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useAddVehicle, useUpdateVehicle } from "@nexus/services";
import { Button, Input, Modal, Select, Switch } from "@nexus/ui-core";
import { useState, type FormEvent } from "react";
import { useOnline } from "../../app/RouteGuard";
import { camel } from "../m38/SupportPlanList";
import { isConflictError, m52ErrorKey, serverFieldPaths, useM52Permission } from "./actionError";

type FieldName = "plate" | "seats";
type FieldErrors = Partial<Record<FieldName, MessageKey>>;

const PLATE_RE = /^[A-Z0-9][A-Z0-9 -]{1,14}$/;

function VehicleForm({
  vehicle,
  onClose,
  onSuccess,
}: {
  readonly vehicle?: Vehicle;
  readonly onClose: () => void;
  readonly onSuccess: (key: MessageKey) => void;
}) {
  const t = useText();
  const online = useOnline();
  const addVehicle = useAddVehicle();
  const updateVehicle = useUpdateVehicle();

  const [plate, setPlate] = useState(vehicle?.plate ?? "");
  const [seatsText, setSeatsText] = useState(vehicle ? String(vehicle.seats) : "24");
  const [kind, setKind] = useState<VehicleKind>(vehicle?.kind ?? "bus");
  const [trackerProvider, setTrackerProvider] = useState(vehicle?.trackerProvider ?? "");
  const [fitnessExpires, setFitnessExpires] = useState(vehicle?.fitnessCertificateExpiresOn ?? "");
  const [active, setActive] = useState(vehicle?.active ?? true);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [submitError, setSubmitError] = useState<MessageKey | null>(null);

  const busy = addVehicle.isPending || updateVehicle.isPending;
  const kindOptions = VehicleKindSchema.options.map((value) => ({
    value,
    label: t(`m52.vehicle.kind.${camel(value)}`),
  }));

  const clear = (field: FieldName) => {
    setFieldErrors((prev) => ({ ...prev, [field]: undefined }));
    setSubmitError(null);
  };

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!online) return setSubmitError("m52.action.offline");

    const errors: FieldErrors = {};
    const normalizedPlate = plate.trim().toUpperCase();
    if (!PLATE_RE.test(normalizedPlate)) errors.plate = "m52.vehicle.plateInvalid";
    const seats = /^\d+$/.test(seatsText.trim())
      ? Number.parseInt(seatsText.trim(), 10)
      : Number.NaN;
    if (!Number.isInteger(seats) || seats < 4 || seats > 90) {
      errors.seats = "m52.vehicle.seatsInvalid";
    }
    if (Object.keys(errors).length > 0) return (setFieldErrors(errors), setSubmitError(null));

    const parsed = VehicleInputSchema.safeParse({
      plate: normalizedPlate,
      seats,
      kind,
      trackerProvider: trackerProvider.trim() || null,
      fitnessCertificateExpiresOn: fitnessExpires.trim() || null,
      active,
    });
    if (!parsed.success) return setSubmitError("m52.action.invalid");

    setFieldErrors({});
    setSubmitError(null);
    try {
      if (vehicle) {
        await updateVehicle.mutateAsync({ vehicleId: vehicle.id, input: parsed.data });
        onClose();
        onSuccess("m52.vehicle.updated");
      } else {
        await addVehicle.mutateAsync(parsed.data);
        onClose();
        onSuccess("m52.vehicle.added");
      }
    } catch (err) {
      if (isConflictError(err)) {
        setFieldErrors({ plate: "m52.vehicle.plateConflict" });
        setSubmitError(null);
        return;
      }
      const paths = serverFieldPaths(err);
      const next: FieldErrors = {};
      if (paths.has("plate")) next.plate = "m52.vehicle.plateInvalid";
      if (paths.has("seats")) next.seats = "m52.vehicle.seatsInvalid";
      if (Object.keys(next).length > 0) {
        setFieldErrors(next);
        setSubmitError(null);
      } else {
        setSubmitError(m52ErrorKey(err));
      }
    }
  }

  return (
    <form noValidate onSubmit={(event) => void handleSubmit(event)} className="space-y-3">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Input
          label={t("m52.vehicle.plate")}
          value={plate}
          required
          maxLength={15}
          className="min-h-11"
          onChange={(e) => (setPlate(e.target.value), clear("plate"))}
          {...(fieldErrors.plate ? { error: t(fieldErrors.plate) } : {})}
        />
        <Input
          type="number"
          min={4}
          max={90}
          label={t("m52.vehicle.seatsField")}
          value={seatsText}
          required
          className="min-h-11"
          onChange={(e) => (setSeatsText(e.target.value), clear("seats"))}
          {...(fieldErrors.seats ? { error: t(fieldErrors.seats) } : {})}
        />
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Select
          label={t("m52.vehicle.kindField")}
          options={kindOptions}
          value={kind}
          className="min-h-11"
          onChange={(e) => setKind(e.target.value as VehicleKind)}
        />
        <Input
          label={t("m52.vehicle.trackerField")}
          value={trackerProvider}
          maxLength={40}
          className="min-h-11"
          onChange={(e) => (setTrackerProvider(e.target.value), setSubmitError(null))}
        />
      </div>
      <Input
        type="date"
        label={t("m52.vehicle.fitnessField")}
        value={fitnessExpires}
        className="min-h-11"
        onChange={(e) => (setFitnessExpires(e.target.value), setSubmitError(null))}
      />
      <Switch
        label={t("m52.vehicle.active")}
        checked={active}
        containerClassName="min-h-11 items-center"
        onCheckedChange={setActive}
      />
      {!online && <p className="text-body-sm text-text-secondary">{t("m52.action.offline")}</p>}
      {submitError && (
        <p role="alert" className="text-body-sm text-danger-text">
          {t(submitError)}
        </p>
      )}
      <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
        <Button variant="secondary" className="min-h-11" disabled={busy} onClick={onClose}>
          {t("common.cancel")}
        </Button>
        <Button type="submit" variant="primary" className="min-h-11" disabled={!online || busy}>
          {busy ? t("m52.action.saving") : t("m52.vehicle.save")}
        </Button>
      </div>
    </form>
  );
}

/** Online-only modal to add or edit a transport vehicle (`m52.transport.manage`). No delete. */
export function VehicleDialog({
  vehicle,
  onNotice,
}: {
  readonly vehicle?: Vehicle;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const online = useOnline();
  const canManage = useM52Permission("m52.transport.manage");
  const [open, setOpen] = useState(false);

  if (!canManage) return null;
  const isEdit = vehicle !== undefined;

  return (
    <Modal
      open={open}
      onOpenChange={setOpen}
      trigger={
        <Button variant={isEdit ? "secondary" : "primary"} className="min-h-11" disabled={!online}>
          {t(isEdit ? "m52.vehicle.edit.open" : "m52.vehicle.add.open")}
        </Button>
      }
      title={t(isEdit ? "m52.vehicle.edit.title" : "m52.vehicle.add.title")}
      description={t(isEdit ? "m52.vehicle.edit.description" : "m52.vehicle.add.description")}
    >
      {open && (
        <VehicleForm
          {...(vehicle ? { vehicle } : {})}
          onClose={() => setOpen(false)}
          onSuccess={onNotice}
        />
      )}
    </Modal>
  );
}
