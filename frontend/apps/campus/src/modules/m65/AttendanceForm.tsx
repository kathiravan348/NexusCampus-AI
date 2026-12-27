import {
  TrainingAttendanceInputSchema,
  TrainingAttendanceStatusSchema,
  type SportTeam,
  type TrainingAttendanceStatus,
  type TrainingSession,
} from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useRecordTrainingAttendance, useThisDeviceId } from "@nexus/services";
import { Button, Modal, Select } from "@nexus/ui-core";
import { useMemo, useState, type FormEvent } from "react";
import { camel } from "../m38/SupportPlanList";
import { m65ErrorKey, useM65Permission } from "./actionError";
import { DialogFooter, useLearnerOptions } from "./TeamsTab";

type RecordAttendanceMutation = ReturnType<typeof useRecordTrainingAttendance>;

function useSquad(team: SportTeam | undefined) {
  const ids = useMemo(() => (team?.squad ?? []).map((m) => m.learnerId), [team]);
  return useLearnerOptions(ids);
}

function AttendanceFields({
  session,
  team,
  deviceId,
  recordAttendance,
  onClose,
  onNotice,
}: {
  readonly session: TrainingSession;
  readonly team: SportTeam | undefined;
  readonly deviceId: string | null;
  readonly recordAttendance: RecordAttendanceMutation;
  readonly onClose: () => void;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const learnerOptions = useSquad(team);
  const statusOptions = TrainingAttendanceStatusSchema.options.map((value) => ({
    value,
    label: t(`m65.training.status.${camel(value)}`),
  }));

  const [learnerId, setLearnerId] = useState("");
  const [status, setStatus] = useState<TrainingAttendanceStatus>("present");
  const [submitError, setSubmitError] = useState<MessageKey | null>(null);

  const effectiveLearnerId = learnerOptions.some((o) => o.value === learnerId)
    ? learnerId
    : (learnerOptions[0]?.value ?? "");

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!deviceId) return setSubmitError("m65.attendance.deviceRequired");
    if (!effectiveLearnerId) return setSubmitError("m65.attendance.noSquad");

    const parsed = TrainingAttendanceInputSchema.safeParse({
      sessionId: session.id,
      learnerId: effectiveLearnerId,
      status,
      at: new Date().toISOString(),
      clientId: globalThis.crypto.randomUUID(),
      deviceId,
    });
    if (!parsed.success) return setSubmitError("m65.action.invalid");

    setSubmitError(null);
    try {
      const result = await recordAttendance.mutateAsync(parsed.data);
      onClose();
      onNotice(result.queued ? "m65.attendance.queued" : "m65.attendance.recorded");
    } catch (err) {
      setSubmitError(m65ErrorKey(err, { allowOffline: true }));
    }
  }

  return (
    <form noValidate onSubmit={(e) => void handleSubmit(e)} className="space-y-3">
      {learnerOptions.length === 0 ? (
        <p className="text-body-sm text-text-secondary">{t("m65.attendance.noSquad")}</p>
      ) : (
        <Select
          label={t("m65.attendance.learner")}
          options={learnerOptions}
          value={effectiveLearnerId}
          required
          className="min-h-11"
          onChange={(e) => (setLearnerId(e.target.value), setSubmitError(null))}
        />
      )}
      <Select
        label={t("m65.attendance.status")}
        options={statusOptions}
        value={status}
        className="min-h-11"
        onChange={(e) => (
          setStatus(e.target.value as TrainingAttendanceStatus),
          setSubmitError(null)
        )}
      />
      {deviceId === null && (
        <p className="text-body-sm text-text-secondary">{t("m65.attendance.deviceRequired")}</p>
      )}
      {submitError && (
        <p role="alert" className="text-body-sm text-danger-text">
          {t(submitError)}
        </p>
      )}
      <DialogFooter
        busy={recordAttendance.isPending}
        disabled={deviceId === null || learnerOptions.length === 0}
        cancelLabel={t("common.cancel")}
        submitLabel={
          recordAttendance.isPending ? t("m65.action.saving") : t("m65.attendance.submit")
        }
        onCancel={onClose}
      />
    </form>
  );
}

/**
 * L2 offline-capable pitch-side attendance modal (`m65.sports.manage`).
 * Sends only through `useRecordTrainingAttendance` (outbox, append-only) with `useThisDeviceId()`.
 * Never echoes learner names or ids in notices, titles, URLs or logs (V-7).
 */
export function AttendanceForm({
  session,
  team,
  onNotice,
}: {
  readonly session: TrainingSession;
  readonly team: SportTeam | undefined;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const canManage = useM65Permission("m65.sports.manage");
  const deviceId = useThisDeviceId();
  const recordAttendance = useRecordTrainingAttendance();
  const [open, setOpen] = useState(false);
  // The names must be there before the pitch is out of reach of the network.
  useSquad(canManage ? team : undefined);

  if (!canManage) return null;

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Modal
        open={open}
        onOpenChange={setOpen}
        trigger={
          <Button variant="primary" size="sm" className="min-h-11" disabled={deviceId === null}>
            {t("m65.attendance.open")}
          </Button>
        }
        title={t("m65.attendance.title")}
        description={t("m65.attendance.description")}
      >
        {open && (
          <AttendanceFields
            session={session}
            team={team}
            deviceId={deviceId}
            recordAttendance={recordAttendance}
            onClose={() => setOpen(false)}
            onNotice={onNotice}
          />
        )}
      </Modal>
      {deviceId === null && (
        <p className="text-body-sm text-text-secondary">{t("m65.attendance.deviceRequired")}</p>
      )}
    </div>
  );
}
