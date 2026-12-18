import { DriverAssignmentInputSchema, type Vehicle } from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useAddDriverAssignment, useDriverAssignments, useMe } from "@nexus/services";
import { Button, Input, Modal, Select } from "@nexus/ui-core";
import { useMemo, useState, type FormEvent } from "react";
import { useOnline } from "../../app/RouteGuard";
import { useRuntime } from "../../app/TenantRuntime";
import { useM49StaffName } from "../m49/StaffPicker";
import { m52ErrorKey, serverFieldPaths, todayIsoDate, useM52Permission } from "./actionError";
import { DialogFooter, FormStatus } from "./RoutesTab";

type DriverField = "driverStaffProfileId" | "attendantStaffProfileId" | "validFrom" | "validTo";

function DriverAssignmentForm({
  vehicle,
  onClose,
  onSuccess,
}: {
  readonly vehicle: Vehicle;
  readonly onClose: () => void;
  readonly onSuccess: () => void;
}) {
  const t = useText();
  const online = useOnline();
  const { timeZone } = useRuntime();
  const me = useMe();
  const existing = useDriverAssignments();
  const staffName = useM49StaffName();
  const addAssignment = useAddDriverAssignment();

  const staffOptions = useMemo(() => {
    const ids = new Set<string>();
    for (const p of me.data?.roleProfiles ?? []) {
      if (p.kind === "staff" && p.status === "active") ids.add(p.id);
    }
    for (const row of existing.data?.items ?? []) {
      ids.add(row.driverStaffProfileId);
      if (row.attendantStaffProfileId) ids.add(row.attendantStaffProfileId);
    }
    return [...ids].map((id, i) => ({ value: id, label: staffName(id, i) }));
  }, [me.data, existing.data, staffName]);

  const [driverId, setDriverId] = useState("");
  const [attendantId, setAttendantId] = useState("");
  const [validFrom, setValidFrom] = useState(() => todayIsoDate(timeZone));
  const [validTo, setValidTo] = useState("");
  const [errors, setErrors] = useState<Partial<Record<DriverField, MessageKey>>>({});
  const [submitError, setSubmitError] = useState<MessageKey | null>(null);

  const effectiveDriverId = driverId || staffOptions[0]?.value || "";
  const attendantOptions = [
    { value: "", label: t("m52.driverAssignment.noAttendant") },
    ...staffOptions,
  ];
  const clear = (f: DriverField) => (
    setErrors((p) => ({ ...p, [f]: undefined })),
    setSubmitError(null)
  );
  const err = (f: DriverField) => (errors[f] ? { error: t(errors[f]) } : {});

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!online) return setSubmitError("m52.action.offline");
    const next: Partial<Record<DriverField, MessageKey>> = {};
    if (!effectiveDriverId) next.driverStaffProfileId = "m52.driverAssignment.driverRequired";
    if (attendantId && attendantId === effectiveDriverId)
      next.attendantStaffProfileId = "m52.driverAssignment.samePerson";
    if (!validFrom) next.validFrom = "m52.driverAssignment.validFromRequired";
    else if (validTo && validTo < validFrom)
      next.validTo = "m52.driverAssignment.validToBeforeFrom";
    if (Object.keys(next).length > 0) return (setErrors(next), setSubmitError(null));

    const parsed = DriverAssignmentInputSchema.safeParse({
      vehicleId: vehicle.id,
      driverStaffProfileId: effectiveDriverId,
      attendantStaffProfileId: attendantId || null,
      validFrom,
      validTo: validTo || null,
    });
    if (!parsed.success) return setSubmitError("m52.action.invalid");
    setErrors({});
    setSubmitError(null);
    try {
      await addAssignment.mutateAsync(parsed.data);
      onClose();
      onSuccess();
    } catch (e) {
      const paths = serverFieldPaths(e);
      const mapped: Partial<Record<DriverField, MessageKey>> = {};
      if (paths.has("attendantStaffProfileId"))
        mapped.attendantStaffProfileId = "m52.driverAssignment.samePerson";
      if (paths.has("validTo")) mapped.validTo = "m52.driverAssignment.validToBeforeFrom";
      if (Object.keys(mapped).length > 0) return (setErrors(mapped), setSubmitError(null));
      setSubmitError(m52ErrorKey(e));
    }
  }

  return (
    <form noValidate onSubmit={(e) => void handleSubmit(e)} className="space-y-3">
      <Select
        label={t("m52.driverAssignment.driver")}
        options={staffOptions}
        value={effectiveDriverId}
        required
        className="min-h-11"
        onChange={(e) => (
          setDriverId(e.target.value),
          clear("driverStaffProfileId"),
          clear("attendantStaffProfileId")
        )}
        {...err("driverStaffProfileId")}
      />
      <Select
        label={t("m52.driverAssignment.attendant")}
        options={attendantOptions}
        value={attendantId}
        className="min-h-11"
        onChange={(e) => (setAttendantId(e.target.value), clear("attendantStaffProfileId"))}
        {...err("attendantStaffProfileId")}
      />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Input
          type="date"
          label={t("m52.driverAssignment.validFrom")}
          value={validFrom}
          required
          className="min-h-11"
          onChange={(e) => (setValidFrom(e.target.value), clear("validFrom"), clear("validTo"))}
          {...err("validFrom")}
        />
        <Input
          type="date"
          label={t("m52.driverAssignment.validTo")}
          value={validTo}
          className="min-h-11"
          onChange={(e) => (setValidTo(e.target.value), clear("validTo"))}
          {...err("validTo")}
        />
      </div>
      <FormStatus online={online} error={submitError} />
      <DialogFooter
        busy={addAssignment.isPending}
        disabled={!online}
        cancelLabel={t("common.cancel")}
        submitLabel={
          addAssignment.isPending ? t("m52.action.saving") : t("m52.driverAssignment.submit")
        }
        onCancel={onClose}
      />
    </form>
  );
}

/** Online-only modal to assign a driver and optional attendant to a vehicle (`m52.transport.manage`). */
export function DriverAssignmentDialog({
  vehicle,
  onNotice,
}: {
  readonly vehicle: Vehicle;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const online = useOnline();
  const canManage = useM52Permission("m52.transport.manage");
  const [open, setOpen] = useState(false);
  if (!canManage) return null;

  return (
    <Modal
      open={open}
      onOpenChange={setOpen}
      trigger={
        <Button variant="secondary" className="min-h-11" disabled={!online}>
          {t("m52.driverAssignment.open")}
        </Button>
      }
      title={t("m52.driverAssignment.title")}
      description={t("m52.driverAssignment.description")}
    >
      {open && (
        <DriverAssignmentForm
          vehicle={vehicle}
          onClose={() => setOpen(false)}
          onSuccess={() => onNotice("m52.driverAssignment.added")}
        />
      )}
    </Modal>
  );
}
