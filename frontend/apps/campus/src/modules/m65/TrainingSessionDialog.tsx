import { TrainingSessionInputSchema, type SportTeam } from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useAddTrainingSession } from "@nexus/services";
import { Button, Input, Modal, Select } from "@nexus/ui-core";
import { useMemo, useState, type FormEvent } from "react";
import { useOnline } from "../../app/RouteGuard";
import { localDateTimeToUtc, m65ErrorKey, serverFieldPaths, useM65Permission } from "./actionError";
import { DialogFooter, FormStatus } from "./TeamsTab";

type SessionField = "teamId" | "startsAt" | "durationMinutes" | "focus";

function TrainingSessionForm({
  teams,
  onClose,
  onSuccess,
}: {
  readonly teams: readonly SportTeam[];
  readonly onClose: () => void;
  readonly onSuccess: () => void;
}) {
  const t = useText();
  const online = useOnline();
  const addSession = useAddTrainingSession();

  const teamOptions = useMemo(
    () =>
      [...teams]
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((team) => ({ value: team.id, label: team.name })),
    [teams],
  );

  const [teamId, setTeamId] = useState("");
  const [startsAt, setStartsAt] = useState("2026-12-21T16:00");
  const [durationText, setDurationText] = useState("60");
  const [focus, setFocus] = useState("");
  const [errors, setErrors] = useState<Partial<Record<SessionField, MessageKey>>>({});
  const [submitError, setSubmitError] = useState<MessageKey | null>(null);

  const effectiveTeamId = teamId || teamOptions[0]?.value || "";
  const clear = (f: SessionField) => (
    setErrors((p) => ({ ...p, [f]: undefined })),
    setSubmitError(null)
  );

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!online) return setSubmitError("m65.action.offline");
    const next: Partial<Record<SessionField, MessageKey>> = {};
    if (!effectiveTeamId) next.teamId = "m65.fixture.error.team";
    const utc = localDateTimeToUtc(startsAt);
    if (!utc) next.startsAt = "m65.fixture.error.startsAt";
    const duration = /^\d+$/.test(durationText.trim())
      ? Number.parseInt(durationText.trim(), 10)
      : Number.NaN;
    if (!Number.isInteger(duration) || duration < 15 || duration > 300) {
      next.durationMinutes = "m65.training.session.error.duration";
    }
    if (!focus.trim() || focus.trim().length > 200) {
      next.focus = "m65.training.session.error.focus";
    }
    if (Object.keys(next).length > 0) return (setErrors(next), setSubmitError(null));

    const parsed = TrainingSessionInputSchema.safeParse({
      teamId: effectiveTeamId,
      startsAt: utc,
      durationMinutes: duration,
      focus: focus.trim(),
    });
    if (!parsed.success) return setSubmitError("m65.action.invalid");
    setErrors({});
    setSubmitError(null);
    try {
      await addSession.mutateAsync(parsed.data);
      onClose();
      onSuccess();
    } catch (err) {
      const paths = serverFieldPaths(err);
      const mapped: Partial<Record<SessionField, MessageKey>> = {};
      if (paths.has("startsAt")) mapped.startsAt = "m65.fixture.error.startsAt";
      if (paths.has("durationMinutes"))
        mapped.durationMinutes = "m65.training.session.error.duration";
      if (paths.has("focus")) mapped.focus = "m65.training.session.error.focus";
      if (Object.keys(mapped).length > 0) return (setErrors(mapped), setSubmitError(null));
      setSubmitError(m65ErrorKey(err));
    }
  }

  return (
    <form noValidate onSubmit={(e) => void handleSubmit(e)} className="space-y-3">
      <Select
        label={t("m65.training.session.team")}
        options={teamOptions}
        value={effectiveTeamId}
        required
        className="min-h-11"
        onChange={(e) => (setTeamId(e.target.value), clear("teamId"))}
        {...(errors.teamId ? { error: t(errors.teamId) } : {})}
      />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Input
          type="datetime-local"
          label={t("m65.training.session.startsAt")}
          value={startsAt}
          required
          className="min-h-11"
          onChange={(e) => (setStartsAt(e.target.value), clear("startsAt"))}
          {...(errors.startsAt ? { error: t(errors.startsAt) } : {})}
        />
        <Input
          type="number"
          min={15}
          max={300}
          label={t("m65.training.session.duration")}
          value={durationText}
          required
          className="min-h-11"
          onChange={(e) => (setDurationText(e.target.value), clear("durationMinutes"))}
          {...(errors.durationMinutes ? { error: t(errors.durationMinutes) } : {})}
        />
      </div>
      <Input
        label={t("m65.training.session.focus")}
        value={focus}
        required
        maxLength={200}
        className="min-h-11"
        onChange={(e) => (setFocus(e.target.value), clear("focus"))}
        {...(errors.focus ? { error: t(errors.focus) } : {})}
      />
      <FormStatus online={online} error={submitError} />
      <DialogFooter
        busy={addSession.isPending}
        disabled={!online || teamOptions.length === 0}
        cancelLabel={t("common.cancel")}
        submitLabel={addSession.isPending ? t("m65.action.saving") : t("m65.training.session.save")}
        onCancel={onClose}
      />
    </form>
  );
}

/** Online-only modal to schedule a training session (`m65.sports.manage`). */
export function TrainingSessionDialog({
  teams,
  onNotice,
}: {
  readonly teams: readonly SportTeam[];
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const online = useOnline();
  const canManage = useM65Permission("m65.sports.manage");
  const [open, setOpen] = useState(false);

  if (!canManage) return null;

  return (
    <Modal
      open={open}
      onOpenChange={setOpen}
      trigger={
        <Button variant="primary" className="min-h-11" disabled={!online}>
          {t("m65.training.session.open")}
        </Button>
      }
      title={t("m65.training.session.title")}
      description={t("m65.training.session.description")}
    >
      {open && (
        <TrainingSessionForm
          teams={teams}
          onClose={() => setOpen(false)}
          onSuccess={() => onNotice("m65.training.session.added")}
        />
      )}
    </Modal>
  );
}
