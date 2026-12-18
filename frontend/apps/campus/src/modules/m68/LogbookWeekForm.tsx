import { LogbookWeekInputSchema, type Internship, type LogbookEntry } from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useSaveLogbookWeek, useThisDeviceId } from "@nexus/services";
import { Button, Input, Modal, Select, Textarea } from "@nexus/ui-core";
import { useMemo, useState } from "react";
import { isMondayIsoDate, m68ErrorKey, serverFieldPaths, useM68Permission } from "./actionError";
import { internshipLabel } from "./InternshipsTab";

type FieldKey = "internshipId" | "weekStarting" | "tasks" | "learning" | "hours";

const FIELD_ERRORS: Readonly<Record<FieldKey, MessageKey>> = {
  internshipId: "m68.logbook.error.internship",
  weekStarting: "m68.logbook.error.weekStarting",
  tasks: "m68.logbook.error.tasks",
  learning: "m68.logbook.error.learning",
  hours: "m68.logbook.error.hours",
};

type SaveLogbookWeekMutation = ReturnType<typeof useSaveLogbookWeek>;

function LogbookFields({
  entry,
  activeInternships,
  deviceId,
  saveWeek,
  onClose,
  onNotice,
}: {
  readonly entry?: LogbookEntry;
  readonly activeInternships: readonly Internship[];
  readonly deviceId: string | null;
  readonly saveWeek: SaveLogbookWeekMutation;
  readonly onClose: () => void;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const [clientId] = useState(() => entry?.clientId ?? globalThis.crypto.randomUUID());

  const internshipOptions = useMemo(
    () => activeInternships.map((row) => ({ value: row.id, label: internshipLabel(row) })),
    [activeInternships],
  );

  const [internshipId, setInternshipId] = useState(
    entry?.internshipId ?? activeInternships[0]?.id ?? "",
  );
  const [weekStarting, setWeekStarting] = useState(entry?.weekStarting ?? "");
  const [tasks, setTasks] = useState(entry?.tasks ?? "");
  const [learning, setLearning] = useState(entry?.learning ?? "");
  const [hours, setHours] = useState(entry ? String(entry.hours) : "35");
  const [errors, setErrors] = useState<Partial<Record<FieldKey, MessageKey>>>({});
  const [submitError, setSubmitError] = useState<MessageKey | null>(null);

  const effectiveInternship =
    entry?.internshipId ?? (internshipId || activeInternships[0]?.id || "");
  const clear = (k: FieldKey) => {
    setErrors((prev) => ({ ...prev, [k]: undefined }));
    setSubmitError(null);
  };

  async function submitWeek(submit: boolean) {
    if (!deviceId) return setSubmitError("m68.logbook.deviceRequired");
    const next: Partial<Record<FieldKey, MessageKey>> = {};
    if (!effectiveInternship) next.internshipId = FIELD_ERRORS.internshipId;
    if (!isMondayIsoDate(weekStarting)) next.weekStarting = FIELD_ERRORS.weekStarting;
    const trimmedTasks = tasks.trim();
    const trimmedLearning = learning.trim();
    if (!trimmedTasks || trimmedTasks.length > 2000) next.tasks = FIELD_ERRORS.tasks;
    if (!trimmedLearning || trimmedLearning.length > 2000) next.learning = FIELD_ERRORS.learning;
    const hrs = Number(hours);
    if (!Number.isFinite(hrs) || hrs < 0 || hrs > 80 || (hrs * 4) % 1 !== 0) {
      next.hours = FIELD_ERRORS.hours;
    }
    if (Object.keys(next).length > 0) return (setErrors(next), setSubmitError(null));

    const parsed = LogbookWeekInputSchema.safeParse({
      internshipId: effectiveInternship,
      weekStarting,
      tasks: trimmedTasks,
      learning: trimmedLearning,
      hours: hrs,
      clientId,
      deviceId,
      submit,
    });
    if (!parsed.success) return setSubmitError("m68.action.invalid");

    setErrors({});
    setSubmitError(null);
    try {
      const result = await saveWeek.mutateAsync(parsed.data);
      onClose();
      onNotice(
        result.queued
          ? "m68.logbook.queued"
          : submit
            ? "m68.logbook.submitted"
            : "m68.logbook.saved",
      );
    } catch (err) {
      const mapped: Partial<Record<FieldKey, MessageKey>> = {};
      for (const p of serverFieldPaths(err)) {
        if (p in FIELD_ERRORS) mapped[p as FieldKey] = FIELD_ERRORS[p as FieldKey];
      }
      if (Object.keys(mapped).length > 0) setErrors(mapped);
      else setSubmitError(m68ErrorKey(err, { allowOffline: true }));
    }
  }

  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        void submitWeek(false);
      }}
      className="space-y-3"
    >
      {!entry && (
        <Select
          label={t("m68.logbook.field.internship")}
          options={internshipOptions}
          value={effectiveInternship}
          error={errors.internshipId ? t(errors.internshipId) : undefined}
          className="min-h-11"
          onChange={(e) => (setInternshipId(e.target.value), clear("internshipId"))}
        />
      )}
      <Input
        label={t("m68.logbook.field.weekStarting")}
        type="date"
        value={weekStarting}
        required
        disabled={!!entry}
        error={errors.weekStarting ? t(errors.weekStarting) : undefined}
        onChange={(e) => (setWeekStarting(e.target.value), clear("weekStarting"))}
      />
      <Textarea
        label={t("m68.logbook.field.tasks")}
        value={tasks}
        required
        error={errors.tasks ? t(errors.tasks) : undefined}
        onChange={(e) => (setTasks(e.target.value), clear("tasks"))}
      />
      <Textarea
        label={t("m68.logbook.field.learning")}
        value={learning}
        required
        error={errors.learning ? t(errors.learning) : undefined}
        onChange={(e) => (setLearning(e.target.value), clear("learning"))}
      />
      <Input
        label={t("m68.logbook.field.hours")}
        type="number"
        step="0.25"
        min={0}
        max={80}
        value={hours}
        required
        error={errors.hours ? t(errors.hours) : undefined}
        onChange={(e) => (setHours(e.target.value), clear("hours"))}
      />
      {deviceId === null && (
        <p className="text-body-sm text-text-secondary">{t("m68.logbook.deviceRequired")}</p>
      )}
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
          disabled={saveWeek.isPending}
          onClick={onClose}
        >
          {t("common.cancel")}
        </Button>
        <Button
          type="button"
          variant="secondary"
          className="min-h-11"
          disabled={deviceId === null || saveWeek.isPending}
          onClick={() => void submitWeek(false)}
        >
          {saveWeek.isPending ? t("m68.action.saving") : t("m68.logbook.saveDraft")}
        </Button>
        <Button
          type="button"
          variant="primary"
          className="min-h-11"
          disabled={deviceId === null || saveWeek.isPending}
          onClick={() => void submitWeek(true)}
        >
          {saveWeek.isPending ? t("m68.action.saving") : t("m68.logbook.submit")}
        </Button>
      </div>
    </form>
  );
}

/**
 * L2 offline-capable learner logbook week modal (`m68.logbook.write`).
 * Sends only through `useSaveLogbookWeek` (outbox, `lww-audited`) with `useThisDeviceId()`.
 * Never echoes learner names/ids, tasks, learning or comments in notices, titles or logs (V-7).
 */
export function LogbookWeekForm({
  entry,
  internships,
  onNotice,
}: {
  readonly entry?: LogbookEntry;
  readonly internships: readonly Internship[];
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const canWrite = useM68Permission("m68.logbook.write");
  const deviceId = useThisDeviceId();
  const saveWeek = useSaveLogbookWeek();
  const [open, setOpen] = useState(false);

  const activeInternships = useMemo(
    () => internships.filter((row) => row.status === "active"),
    [internships],
  );

  if (!canWrite) return null;
  if (entry && entry.status !== "draft" && entry.status !== "returned") return null;
  if (!entry && activeInternships.length === 0) return null;

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Modal
        open={open}
        onOpenChange={setOpen}
        trigger={
          <Button
            type="button"
            variant={entry ? "secondary" : "primary"}
            size="sm"
            className="min-h-11"
            disabled={deviceId === null}
          >
            {t(entry ? "m68.logbook.edit" : "m68.logbook.write")}
          </Button>
        }
        title={t(entry ? "m68.logbook.editTitle" : "m68.logbook.writeTitle")}
        description={t(entry ? "m68.logbook.editDescription" : "m68.logbook.writeDescription")}
      >
        {open && (
          <LogbookFields
            entry={entry}
            activeInternships={activeInternships}
            deviceId={deviceId}
            saveWeek={saveWeek}
            onClose={() => setOpen(false)}
            onNotice={onNotice}
          />
        )}
      </Modal>
      {deviceId === null && (
        <p className="text-body-sm text-text-secondary">{t("m68.logbook.deviceRequired")}</p>
      )}
    </div>
  );
}
