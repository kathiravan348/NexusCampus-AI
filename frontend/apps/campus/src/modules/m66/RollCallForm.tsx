import {
  TripRollCallInputSchema,
  TripRollCallStatusSchema,
  type Trip,
  type TripRollCallStatus,
} from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useRecordTripRollCall, useThisDeviceId } from "@nexus/services";
import { Button, Input, Modal, Select } from "@nexus/ui-core";
import { useState, type FormEvent } from "react";
import { camel } from "../m38/SupportPlanList";
import { useLearnerNamesReady, usePatientName } from "../m61/usePatientName";
import { m66ErrorKey, useM66Permission } from "./actionError";

function LearnerMarkSelect({
  learnerId,
  value,
  options,
  onChange,
}: {
  readonly learnerId: string;
  readonly value: TripRollCallStatus;
  readonly options: { value: TripRollCallStatus; label: string }[];
  readonly onChange: (status: TripRollCallStatus) => void;
}) {
  const learnerName = usePatientName("learner", learnerId);
  return (
    <li className="min-w-0">
      <Select
        label={learnerName}
        options={options}
        value={value}
        className="min-h-11"
        onChange={(e) => onChange(e.target.value as TripRollCallStatus)}
      />
    </li>
  );
}

function RollCallFields({
  trip,
  deviceId,
  recordRollCall,
  onClose,
  onNotice,
}: {
  readonly trip: Trip;
  readonly deviceId: string;
  readonly recordRollCall: ReturnType<typeof useRecordTripRollCall>;
  readonly onClose: () => void;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const [point, setPoint] = useState("");
  const [marks, setMarks] = useState<Readonly<Record<string, TripRollCallStatus>>>(() =>
    Object.fromEntries(trip.learnerIds.map((id) => [id, "present" as const])),
  );
  const [pointError, setPointError] = useState<MessageKey | null>(null);
  const [submitError, setSubmitError] = useState<MessageKey | null>(null);

  const statusOptions = TripRollCallStatusSchema.options.map((value) => ({
    value,
    label: t(`m66.rollCall.status.${camel(value)}`),
  }));

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (point.trim().length === 0) {
      setPointError("m66.rollCall.form.pointRequired");
      setSubmitError(null);
      return;
    }
    const parsed = TripRollCallInputSchema.safeParse({
      tripId: trip.id,
      point: point.trim(),
      takenAt: new Date().toISOString(),
      marks: trip.learnerIds.map((learnerId) => ({
        learnerId,
        status: marks[learnerId] ?? "present",
      })),
      clientId: globalThis.crypto.randomUUID(),
      deviceId,
    });
    if (!parsed.success) {
      setSubmitError("m66.action.invalid");
      return;
    }
    setPointError(null);
    setSubmitError(null);
    try {
      const outcome = await recordRollCall.mutateAsync(parsed.data);
      onClose();
      onNotice(outcome.queued ? "m66.rollCall.queued" : "m66.rollCall.recorded");
    } catch (err) {
      setSubmitError(m66ErrorKey(err, { allowOffline: true }));
    }
  }

  return (
    <form noValidate onSubmit={(event) => void handleSubmit(event)} className="space-y-3">
      <Input
        label={t("m66.rollCall.form.point")}
        value={point}
        required
        className="min-h-11"
        onChange={(e) => setPoint(e.target.value)}
        {...(pointError ? { error: t(pointError) } : {})}
      />
      <ul aria-label={t("m66.rollCall.marks")} className="space-y-2">
        {trip.learnerIds.map((learnerId) => (
          <LearnerMarkSelect
            key={learnerId}
            learnerId={learnerId}
            value={marks[learnerId] ?? "present"}
            options={statusOptions}
            onChange={(status) => setMarks((prev) => ({ ...prev, [learnerId]: status }))}
          />
        ))}
      </ul>
      {submitError && (
        <p role="alert" className="text-body-sm text-danger-text">
          {t(submitError)}
        </p>
      )}
      <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
        <Button
          type="button"
          variant="secondary"
          className="min-h-11"
          disabled={recordRollCall.isPending}
          onClick={onClose}
        >
          {t("common.cancel")}
        </Button>
        <Button
          type="submit"
          variant="primary"
          className="min-h-11"
          disabled={recordRollCall.isPending || trip.learnerIds.length === 0}
        >
          {recordRollCall.isPending ? t("m66.action.saving") : t("m66.rollCall.form.submit")}
        </Button>
      </div>
    </form>
  );
}

/**
 * L2 offline-capable trip roll call form (`m66.rollcall.record` or `m66.trips.manage`).
 * Only shown on a `running` trip to managers or trip staff; append-only through the outbox hook.
 */
export function RollCallForm({
  trip,
  isTripStaff,
  onNotice,
}: {
  readonly trip: Trip;
  readonly isTripStaff: boolean;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const canManage = useM66Permission("m66.trips.manage");
  const canRollCall = useM66Permission("m66.rollcall.record");
  const deviceId = useThisDeviceId();
  const recordRollCall = useRecordTripRollCall();
  const [open, setOpen] = useState(false);

  const allowed = (canManage || (canRollCall && isTripStaff)) && trip.status === "running";
  useLearnerNamesReady(allowed ? trip.learnerIds : []);
  if (!allowed) return null;

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Modal
        open={open}
        onOpenChange={setOpen}
        trigger={
          <Button
            type="button"
            variant="primary"
            size="sm"
            className="min-h-11"
            disabled={deviceId === null || trip.learnerIds.length === 0}
          >
            {t("m66.rollCall.record")}
          </Button>
        }
        title={t("m66.rollCall.recordTitle")}
      >
        {open && deviceId !== null && (
          <RollCallFields
            trip={trip}
            deviceId={deviceId}
            recordRollCall={recordRollCall}
            onClose={() => setOpen(false)}
            onNotice={onNotice}
          />
        )}
      </Modal>
      {deviceId === null && (
        <p className="text-body-sm text-text-secondary">{t("m66.rollCall.deviceRequired")}</p>
      )}
    </div>
  );
}
