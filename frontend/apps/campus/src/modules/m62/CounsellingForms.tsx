import {
  CounsellingModeSchema,
  CounsellingSessionInputSchema,
  CounsellingSessionUpdateInputSchema,
  type CounsellingMode,
  type CounsellingSession,
} from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useAddCounsellingSession, useUpdateCounsellingSession } from "@nexus/services";
import { Input, Select, Textarea } from "@nexus/ui-core";
import { useState, type FormEvent } from "react";
import { camel } from "../m38/SupportPlanList";
import { localInputNow, localInputToUtcIso } from "../m61/validation";
import { m62ErrorKey, m62FieldPaths, useOwnStaffProfileId } from "./actionError";
import { LearnerField, M62FormFooter, OnlineActionModal } from "./PointForm";

type AddField = "learnerId" | "startsAt" | "durationMinutes" | "followUpOn";

function AddSessionFields({
  onClose,
  onNotice,
}: {
  readonly onClose: () => void;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const add = useAddCounsellingSession();
  const [learnerId, setLearnerId] = useState("");
  const [startsAt, setStartsAt] = useState(localInputNow);
  const [duration, setDuration] = useState("30");
  const [mode, setMode] = useState<CounsellingMode>("in_person");
  const [notes, setNotes] = useState("");
  const [followUpOn, setFollowUpOn] = useState("");
  const [errors, setErrors] = useState<Partial<Record<AddField, MessageKey>>>({});
  const [submitError, setSubmitError] = useState<MessageKey | null>(null);

  const clear = (k: AddField) => setErrors((p) => ({ ...p, [k]: undefined }));

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields: Partial<Record<AddField, MessageKey>> = {};
    const minutes = Number(duration);
    if (!learnerId.trim()) fields.learnerId = "m62.point.learnerRequired";
    const startsIso = localInputToUtcIso(startsAt);
    if (!startsIso) fields.startsAt = "m62.counselling.startsAtInvalid";
    if (!Number.isInteger(minutes) || minutes < 5 || minutes > 180) {
      fields.durationMinutes = "m62.counselling.durationInvalid";
    }
    const followUp = followUpOn.trim() || null;
    if (followUp !== null && !/^\d{4}-\d{2}-\d{2}$/.test(followUp)) {
      fields.followUpOn = "m62.counselling.followUpInvalid";
    }
    if (Object.keys(fields).length > 0) {
      setErrors(fields);
      return setSubmitError(null);
    }

    const parsed = CounsellingSessionInputSchema.safeParse({
      learnerId: learnerId.trim(),
      startsAt: startsIso,
      durationMinutes: minutes,
      mode,
      notes: notes.trim() || null,
      followUpOn: followUp,
    });
    if (!parsed.success) return setSubmitError("m62.action.invalid");

    setErrors({});
    setSubmitError(null);
    try {
      await add.mutateAsync(parsed.data);
      onClose();
      onNotice("m62.counselling.added");
    } catch (err) {
      const paths = m62FieldPaths(err);
      const srv: Partial<Record<AddField, MessageKey>> = {};
      if (paths.has("learnerId")) srv.learnerId = "m62.point.learnerRequired";
      if (paths.has("startsAt")) srv.startsAt = "m62.counselling.startsAtInvalid";
      if (paths.has("durationMinutes")) srv.durationMinutes = "m62.counselling.durationInvalid";
      if (paths.has("followUpOn")) srv.followUpOn = "m62.counselling.followUpInvalid";
      if (Object.keys(srv).length > 0) setErrors(srv);
      else setSubmitError(m62ErrorKey(err));
    }
  }

  return (
    <form noValidate onSubmit={(e) => void onSubmit(e)} className="space-y-3">
      <LearnerField
        value={learnerId}
        error={errors.learnerId}
        onChange={(v) => {
          setLearnerId(v);
          clear("learnerId");
        }}
      />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Input
          type="datetime-local"
          label={t("m62.counselling.startsAtLabel")}
          value={startsAt}
          required
          className="min-h-11"
          onChange={(e) => {
            setStartsAt(e.target.value);
            clear("startsAt");
          }}
          {...(errors.startsAt ? { error: t(errors.startsAt) } : {})}
        />
        <Input
          type="number"
          min={5}
          max={180}
          step={1}
          label={t("m62.counselling.durationLabel")}
          value={duration}
          required
          className="min-h-11"
          onChange={(e) => {
            setDuration(e.target.value);
            clear("durationMinutes");
          }}
          {...(errors.durationMinutes ? { error: t(errors.durationMinutes) } : {})}
        />
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Select
          label={t("m62.counselling.modeLabel")}
          options={CounsellingModeSchema.options.map((v) => ({
            value: v,
            label: t(`m62.counselling.mode.${camel(v)}`),
          }))}
          value={mode}
          className="min-h-11"
          onChange={(e) => setMode(e.target.value as CounsellingMode)}
        />
        <Input
          type="date"
          label={t("m62.counselling.followUpLabel")}
          value={followUpOn}
          className="min-h-11"
          onChange={(e) => {
            setFollowUpOn(e.target.value);
            clear("followUpOn");
          }}
          {...(errors.followUpOn ? { error: t(errors.followUpOn) } : {})}
        />
      </div>
      <Textarea
        label={t("m62.counselling.notesLabel")}
        value={notes}
        maxLength={4000}
        onChange={(e) => setNotes(e.target.value)}
      />
      <M62FormFooter
        pending={add.isPending}
        submitKey="m62.counselling.addAction"
        error={submitError}
        onClose={onClose}
      />
    </form>
  );
}

function EditSessionFields({
  session,
  onClose,
  onNotice,
}: {
  readonly session: CounsellingSession;
  readonly onClose: () => void;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const update = useUpdateCounsellingSession();
  const [notes, setNotes] = useState(session.notes ?? "");
  const [followUpOn, setFollowUpOn] = useState(session.followUpOn ?? "");
  const [followUpError, setFollowUpError] = useState<MessageKey | null>(null);
  const [submitError, setSubmitError] = useState<MessageKey | null>(null);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const followUp = followUpOn.trim() || null;
    if (followUp !== null && !/^\d{4}-\d{2}-\d{2}$/.test(followUp)) {
      setFollowUpError("m62.counselling.followUpInvalid");
      return setSubmitError(null);
    }
    const parsed = CounsellingSessionUpdateInputSchema.safeParse({
      notes: notes.trim() || null,
      followUpOn: followUp,
    });
    if (!parsed.success) return setSubmitError("m62.action.invalid");

    setFollowUpError(null);
    setSubmitError(null);
    try {
      await update.mutateAsync({ sessionId: session.id, input: parsed.data });
      onClose();
      onNotice("m62.counselling.updated");
    } catch (err) {
      if (m62FieldPaths(err).has("followUpOn")) {
        setFollowUpError("m62.counselling.followUpInvalid");
      } else {
        setSubmitError(m62ErrorKey(err));
      }
    }
  }

  return (
    <form noValidate onSubmit={(e) => void onSubmit(e)} className="space-y-3">
      <Input
        type="date"
        label={t("m62.counselling.followUpLabel")}
        value={followUpOn}
        className="min-h-11"
        onChange={(e) => {
          setFollowUpOn(e.target.value);
          setFollowUpError(null);
        }}
        {...(followUpError ? { error: t(followUpError) } : {})}
      />
      <Textarea
        label={t("m62.counselling.notesLabel")}
        value={notes}
        maxLength={4000}
        onChange={(e) => setNotes(e.target.value)}
      />
      <M62FormFooter
        pending={update.isPending}
        submitKey="m62.counselling.editAction"
        error={submitError}
        onClose={onClose}
      />
    </form>
  );
}

/** Online-only modal to add a counselling session (`m62.counselling.manage`). */
export function AddSessionModal({ onNotice }: { readonly onNotice: (key: MessageKey) => void }) {
  return (
    <OnlineActionModal
      permission="m62.counselling.manage"
      labelKey="m62.counselling.addAction"
      titleKey="m62.counselling.addTitle"
      descKey="m62.counselling.addDescription"
    >
      {(close) => <AddSessionFields onClose={close} onNotice={onNotice} />}
    </OnlineActionModal>
  );
}

/** Online-only modal to edit notes / follow-up on the viewer's own counselling sessions only. */
export function EditSessionModal({
  session,
  onNotice,
}: {
  readonly session: CounsellingSession;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const ownStaffId = useOwnStaffProfileId();
  if (ownStaffId === null || session.counsellorStaffProfileId !== ownStaffId) return null;

  return (
    <OnlineActionModal
      permission="m62.counselling.manage"
      labelKey="m62.counselling.editAction"
      titleKey="m62.counselling.editTitle"
      descKey="m62.counselling.editDescription"
      variant="secondary"
    >
      {(close) => <EditSessionFields session={session} onClose={close} onNotice={onNotice} />}
    </OnlineActionModal>
  );
}
