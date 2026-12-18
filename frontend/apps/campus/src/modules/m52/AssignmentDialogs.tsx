import {
  DriverAssignmentInputSchema,
  StopAssignmentInputSchema,
  type StopAssignment,
  type Vehicle,
} from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import {
  useAddDriverAssignment,
  useAddStopAssignment,
  useDriverAssignments,
  useEndStopAssignment,
  useLearners,
  useMe,
  usePeople,
  useTransportRoutes,
} from "@nexus/services";
import { Button, Input, Modal, Select } from "@nexus/ui-core";
import { useMemo, useState, type FormEvent } from "react";
import { useOnline } from "../../app/RouteGuard";
import { useRuntime } from "../../app/TenantRuntime";
import { useM49StaffName } from "../m49/StaffPicker";
import { m52ErrorKey, serverFieldPaths, todayIsoDate, useM52Permission } from "./actionError";
import { DialogFooter, FormStatus } from "./RoutesTab";

type DriverField = "driverStaffProfileId" | "attendantStaffProfileId" | "validFrom" | "validTo";
type StopField = "learnerId" | "routeId" | "stopId" | "validFrom" | "validTo";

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

function StopAssignmentForm({
  onClose,
  onSuccess,
}: {
  readonly onClose: () => void;
  readonly onSuccess: () => void;
}) {
  const t = useText();
  const online = useOnline();
  const { timeZone } = useRuntime();
  const canReadLearners = useM52Permission("m13.learner.read");
  const learners = useLearners();
  const people = usePeople();
  const routes = useTransportRoutes({ active: true });
  const addStop = useAddStopAssignment();

  const learnerOptions = useMemo(() => {
    if (!canReadLearners) return [];
    const byPerson = new Map(
      (people.data?.items ?? []).map((p) => [p.id, p.preferredName ?? p.legalName]),
    );
    return (learners.data?.items ?? []).map((l) => ({
      value: l.id,
      label: byPerson.get(l.personId) ?? t("m61.patient.learner"),
    }));
  }, [canReadLearners, learners.data, people.data, t]);

  const activeRoutes = useMemo(
    () => [...(routes.data?.items ?? [])].sort((a, b) => a.code.localeCompare(b.code)),
    [routes.data],
  );
  const [learnerId, setLearnerId] = useState("");
  const [routeId, setRouteId] = useState("");
  const [stopId, setStopId] = useState("");
  const [validFrom, setValidFrom] = useState(() => todayIsoDate(timeZone));
  const [validTo, setValidTo] = useState("");
  const [errors, setErrors] = useState<Partial<Record<StopField, MessageKey>>>({});
  const [submitError, setSubmitError] = useState<MessageKey | null>(null);

  const effectiveLearnerId = learnerId || learnerOptions[0]?.value || "";
  const effectiveRouteId = routeId || activeRoutes[0]?.id || "";
  const selectedRoute = activeRoutes.find((r) => r.id === effectiveRouteId);
  const stopOptions = useMemo(
    () =>
      [...(selectedRoute?.stops ?? [])]
        .sort((a, b) => a.order - b.order)
        .map((s) => ({ value: s.id, label: `${s.name} (${s.scheduledTime})` })),
    [selectedRoute],
  );
  const effectiveStopId = stopOptions.some((s) => s.value === stopId)
    ? stopId
    : (stopOptions[0]?.value ?? "");
  const clear = (f: StopField) => (
    setErrors((p) => ({ ...p, [f]: undefined })),
    setSubmitError(null)
  );
  const err = (f: StopField) => (errors[f] ? { error: t(errors[f]) } : {});

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!online) return setSubmitError("m52.action.offline");
    const next: Partial<Record<StopField, MessageKey>> = {};
    if (!effectiveLearnerId) next.learnerId = "m52.stopAssignment.learnerRequired";
    if (!effectiveRouteId) next.routeId = "m52.stopAssignment.routeRequired";
    if (!effectiveStopId) next.stopId = "m52.stopAssignment.stopRequired";
    if (!validFrom) next.validFrom = "m52.stopAssignment.validFromRequired";
    else if (validTo && validTo < validFrom) next.validTo = "m52.stopAssignment.validToBeforeFrom";
    if (Object.keys(next).length > 0) return (setErrors(next), setSubmitError(null));

    const parsed = StopAssignmentInputSchema.safeParse({
      learnerId: effectiveLearnerId,
      routeId: effectiveRouteId,
      stopId: effectiveStopId,
      validFrom,
      validTo: validTo || null,
    });
    if (!parsed.success) return setSubmitError("m52.action.invalid");
    setErrors({});
    setSubmitError(null);
    try {
      await addStop.mutateAsync(parsed.data);
      onClose();
      onSuccess();
    } catch (e) {
      if (serverFieldPaths(e).has("validTo"))
        return (
          setErrors({ validTo: "m52.stopAssignment.validToBeforeFrom" }),
          setSubmitError(null)
        );
      setSubmitError(m52ErrorKey(e));
    }
  }

  return (
    <form noValidate onSubmit={(e) => void handleSubmit(e)} className="space-y-3">
      <Select
        label={t("m52.stopAssignment.learner")}
        placeholder={t("m52.stopAssignment.learnerPlaceholder")}
        options={learnerOptions}
        value={effectiveLearnerId}
        required
        className="min-h-11"
        onChange={(e) => (setLearnerId(e.target.value), clear("learnerId"))}
        {...err("learnerId")}
      />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Select
          label={t("m52.stopAssignment.route")}
          options={activeRoutes.map((r) => ({ value: r.id, label: `${r.code} — ${r.name}` }))}
          value={effectiveRouteId}
          required
          className="min-h-11"
          onChange={(e) => (setRouteId(e.target.value), setStopId(""), clear("routeId"))}
          {...err("routeId")}
        />
        <Select
          label={t("m52.stopAssignment.stop")}
          options={stopOptions}
          value={effectiveStopId}
          required
          className="min-h-11"
          onChange={(e) => (setStopId(e.target.value), clear("stopId"))}
          {...err("stopId")}
        />
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Input
          type="date"
          label={t("m52.stopAssignment.validFrom")}
          value={validFrom}
          required
          className="min-h-11"
          onChange={(e) => (setValidFrom(e.target.value), clear("validFrom"), clear("validTo"))}
          {...err("validFrom")}
        />
        <Input
          type="date"
          label={t("m52.stopAssignment.validTo")}
          value={validTo}
          className="min-h-11"
          onChange={(e) => (setValidTo(e.target.value), clear("validTo"))}
          {...err("validTo")}
        />
      </div>
      <FormStatus online={online} error={submitError} />
      <DialogFooter
        busy={addStop.isPending}
        disabled={!online}
        cancelLabel={t("common.cancel")}
        submitLabel={addStop.isPending ? t("m52.action.saving") : t("m52.stopAssignment.submit")}
        onCancel={onClose}
      />
    </form>
  );
}

/** Online-only modal to assign a learner to a route stop (`m52.transport.manage`). */
export function StopAssignmentDialog({
  onNotice,
}: {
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
        <Button variant="primary" className="min-h-11" disabled={!online}>
          {t("m52.stopAssignment.add.open")}
        </Button>
      }
      title={t("m52.stopAssignment.add.title")}
      description={t("m52.stopAssignment.add.description")}
    >
      {open && (
        <StopAssignmentForm
          onClose={() => setOpen(false)}
          onSuccess={() => onNotice("m52.stopAssignment.added")}
        />
      )}
    </Modal>
  );
}

/** Online-only confirmation to end an open learner stop assignment (`m52.transport.manage`). */
export function EndStopAssignmentButton({
  assignment,
  onNotice,
}: {
  readonly assignment: StopAssignment;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const online = useOnline();
  const canManage = useM52Permission("m52.transport.manage");
  const endAssignment = useEndStopAssignment();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<MessageKey | null>(null);
  if (!canManage || assignment.validTo !== null) return null;

  async function confirm() {
    if (!online) return setError("m52.action.offline");
    setError(null);
    try {
      await endAssignment.mutateAsync({ assignmentId: assignment.id });
      setOpen(false);
      onNotice("m52.stopAssignment.ended");
    } catch (e) {
      setError(m52ErrorKey(e));
    }
  }

  return (
    <Modal
      open={open}
      onOpenChange={(next) => (setOpen(next), setError(null))}
      trigger={
        <Button variant="secondary" size="sm" className="min-h-11" disabled={!online}>
          {t("m52.stopAssignment.end.open")}
        </Button>
      }
      title={t("m52.stopAssignment.end.title")}
      description={t("m52.stopAssignment.end.description")}
    >
      <div className="space-y-3">
        <FormStatus online={online} error={error} />
        <DialogFooter
          busy={endAssignment.isPending}
          disabled={!online}
          submitVariant="danger"
          cancelLabel={t("common.cancel")}
          submitLabel={
            endAssignment.isPending ? t("m52.action.saving") : t("m52.stopAssignment.end.confirm")
          }
          onCancel={() => setOpen(false)}
          onSubmitClick={() => void confirm()}
        />
      </div>
    </Modal>
  );
}
