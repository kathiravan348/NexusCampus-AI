import {
  BoardingEventSchema,
  BoardingScanInputSchema,
  type BoardingEvent,
  type TransportRoute,
  type TransportTrip,
} from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import {
  useNamesOfLearners,
  useRecordBoardingScan,
  useStopAssignments,
  useThisDeviceId,
} from "@nexus/services";
import { Button, Modal, Select } from "@nexus/ui-core";
import { useMemo, useState, type FormEvent } from "react";
import { camel } from "../m38/SupportPlanList";
import { m52ErrorKey, useM52Permission } from "./actionError";

type RecordBoardingScanMutation = ReturnType<typeof useRecordBoardingScan>;

/** The stop of everyone who rides on this trip, and their names. */
function useRiders(trip: TransportTrip, enabled = true) {
  const canReadLearners = useM52Permission("m13.learner.read");
  const assignments = useStopAssignments({ routeId: trip.routeId });

  const validAssignments = useMemo(() => {
    const seen = new Map<string, string>();
    for (const row of assignments.data?.items ?? []) {
      if (row.routeId !== trip.routeId) continue;
      if (row.validFrom > trip.date) continue;
      if (row.validTo !== null && row.validTo < trip.date) continue;
      if (!seen.has(row.learnerId)) seen.set(row.learnerId, row.stopId);
    }
    return seen;
  }, [assignments.data, trip.routeId, trip.date]);

  const { names } = useNamesOfLearners([...validAssignments.keys()], enabled && canReadLearners);
  return { stopOf: validAssignments, names };
}

function BoardingScanFields({
  trip,
  route,
  deviceId,
  recordScan,
  onClose,
  onNotice,
}: {
  readonly trip: TransportTrip;
  readonly route: TransportRoute | undefined;
  readonly deviceId: string | null;
  readonly recordScan: RecordBoardingScanMutation;
  readonly onClose: () => void;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const { stopOf: validAssignments, names } = useRiders(trip);
  const learnerOptions = useMemo(() => {
    return [...validAssignments.keys()].map((id) => ({
      value: id,
      label: names.get(id) ?? t("m52.learner.fallback"),
    }));
  }, [validAssignments, names, t]);

  const stopOptions = useMemo(
    () =>
      [...(route?.stops ?? [])]
        .sort((a, b) => a.order - b.order)
        .map((s) => ({ value: s.id, label: `${s.name} (${s.scheduledTime})` })),
    [route],
  );

  const eventOptions = BoardingEventSchema.options.map((value) => ({
    value,
    label: t(`m52.scan.event.${camel(value)}`),
  }));

  const [learnerId, setLearnerId] = useState("");
  const [stopId, setStopId] = useState("");
  const [scanEvent, setScanEvent] = useState<BoardingEvent>("boarded");
  const [submitError, setSubmitError] = useState<MessageKey | null>(null);

  const effectiveLearnerId = learnerOptions.some((l) => l.value === learnerId)
    ? learnerId
    : (learnerOptions[0]?.value ?? "");
  const assignedStopId = validAssignments.get(effectiveLearnerId) ?? "";
  const effectiveStopId = stopOptions.some((s) => s.value === stopId)
    ? stopId
    : stopOptions.some((s) => s.value === assignedStopId)
      ? assignedStopId
      : (stopOptions[0]?.value ?? "");

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!deviceId) return setSubmitError("m52.scan.record.deviceRequired");
    if (!effectiveLearnerId) return setSubmitError("m52.scan.record.learnerRequired");
    if (!effectiveStopId) return setSubmitError("m52.scan.record.stopRequired");

    const parsed = BoardingScanInputSchema.safeParse({
      tripId: trip.id,
      learnerId: effectiveLearnerId,
      stopId: effectiveStopId,
      event: scanEvent,
      method: "manual",
      at: new Date().toISOString(),
      clientId: globalThis.crypto.randomUUID(),
      deviceId,
    });
    if (!parsed.success) return setSubmitError("m52.action.invalid");

    setSubmitError(null);
    try {
      const result = await recordScan.mutateAsync(parsed.data);
      onClose();
      onNotice(result.queued ? "m52.scan.queued" : "m52.scan.recorded");
    } catch (err) {
      setSubmitError(m52ErrorKey(err, { allowOffline: true }));
    }
  }

  return (
    <form noValidate onSubmit={(event) => void handleSubmit(event)} className="space-y-3">
      {learnerOptions.length === 0 ? (
        <p className="text-body-sm text-text-secondary">{t("m52.scan.record.noLearners")}</p>
      ) : (
        <Select
          label={t("m52.scan.record.learner")}
          options={learnerOptions}
          value={effectiveLearnerId}
          required
          className="min-h-11"
          onChange={(e) => (setLearnerId(e.target.value), setStopId(""), setSubmitError(null))}
        />
      )}
      <Select
        label={t("m52.scan.record.stop")}
        options={stopOptions}
        value={effectiveStopId}
        required
        className="min-h-11"
        onChange={(e) => (setStopId(e.target.value), setSubmitError(null))}
      />
      <Select
        label={t("m52.scan.record.event")}
        options={eventOptions}
        value={scanEvent}
        className="min-h-11"
        onChange={(e) => (setScanEvent(e.target.value as BoardingEvent), setSubmitError(null))}
      />
      {deviceId === null && (
        <p className="text-body-sm text-text-secondary">{t("m52.scan.record.deviceRequired")}</p>
      )}
      {submitError && (
        <p role="alert" className="text-body-sm text-danger-text">
          {t(submitError)}
        </p>
      )}
      <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
        <Button
          variant="secondary"
          className="min-h-11"
          disabled={recordScan.isPending}
          onClick={onClose}
        >
          {t("common.cancel")}
        </Button>
        <Button
          type="submit"
          variant="primary"
          className="min-h-11"
          disabled={
            deviceId === null ||
            learnerOptions.length === 0 ||
            stopOptions.length === 0 ||
            recordScan.isPending
          }
        >
          {recordScan.isPending ? t("m52.action.saving") : t("m52.scan.record.submit")}
        </Button>
      </div>
    </form>
  );
}

/**
 * L3 offline-capable boarding scan modal (`m52.boarding.record` or `m52.transport.manage`) on a running trip.
 * Sends only through the `useRecordBoardingScan` outbox hook with `useThisDeviceId()`.
 * Never echoes learner names/ids, stop names or coordinates in notices or logs (V-7, D192 rule 4).
 */
export function BoardingScanForm({
  trip,
  route,
  onNotice,
}: {
  readonly trip: TransportTrip;
  readonly route: TransportRoute | undefined;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const canRecord = useM52Permission("m52.boarding.record");
  const canManage = useM52Permission("m52.transport.manage");
  const deviceId = useThisDeviceId();
  const recordScan = useRecordBoardingScan();
  const [open, setOpen] = useState(false);
  const allowed = (canRecord || canManage) && trip.status === "running";
  // The names must be there before the bus is out of reach of the network.
  useRiders(trip, allowed);

  if (!allowed) return null;

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Modal
        open={open}
        onOpenChange={setOpen}
        trigger={
          <Button variant="primary" size="sm" className="min-h-11" disabled={deviceId === null}>
            {t("m52.scan.record.open")}
          </Button>
        }
        title={t("m52.scan.record.title")}
        description={t("m52.scan.record.description")}
      >
        {open && (
          <BoardingScanFields
            trip={trip}
            route={route}
            deviceId={deviceId}
            recordScan={recordScan}
            onClose={() => setOpen(false)}
            onNotice={onNotice}
          />
        )}
      </Modal>
      {deviceId === null && (
        <p className="text-body-sm text-text-secondary">{t("m52.scan.record.deviceRequired")}</p>
      )}
    </div>
  );
}
