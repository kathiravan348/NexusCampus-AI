import {
  GuidanceSessionInputSchema,
  GuidanceSessionPatchSchema,
  type GuidanceSession,
} from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import {
  useAddGuidanceSession,
  useLearners,
  usePeople,
  useUpdateGuidanceSession,
} from "@nexus/services";
import { Button, Input, Modal, Select } from "@nexus/ui-core";
import { useMemo, useState, type FormEvent } from "react";
import { useOnline } from "../../app/RouteGuard";
import {
  m67ErrorKey,
  parseLocalDateTimeIso,
  serverFieldPaths,
  toLocalDateTimeInput,
  useM67Permission,
  useOwnStaffProfileId,
} from "./actionError";

const NOTES_CLASS =
  "min-h-20 w-full rounded-md border border-border-default bg-bg-surface px-3 py-2 text-body-sm text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary";

function NotesField({
  id,
  value,
  onChange,
}: {
  readonly id: string;
  readonly value: string;
  readonly onChange: (value: string) => void;
}) {
  const t = useText();
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="block text-body-sm font-medium text-text-primary">
        {t("m67.guidance.form.notes")}
      </label>
      <textarea
        id={id}
        rows={3}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={NOTES_CLASS}
      />
    </div>
  );
}

function GuidanceFooter({
  online,
  pending,
  onCancel,
}: {
  readonly online: boolean;
  readonly pending: boolean;
  readonly onCancel: () => void;
}) {
  const t = useText();
  return (
    <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
      <Button
        type="button"
        variant="secondary"
        className="min-h-11"
        disabled={pending}
        onClick={onCancel}
      >
        {t("common.cancel")}
      </Button>
      <Button type="submit" variant="primary" className="min-h-11" disabled={!online || pending}>
        {pending ? t("m67.action.saving") : t("m67.guidance.form.save")}
      </Button>
    </div>
  );
}

type AddField = "learnerId" | "at" | "topic" | "notes" | "nextStep";
type AddErrors = Partial<Record<AddField, MessageKey>>;

function AddGuidanceForm({
  onClose,
  onSuccess,
}: {
  readonly onClose: () => void;
  readonly onSuccess: (key: MessageKey) => void;
}) {
  const t = useText();
  const online = useOnline();
  const learners = useLearners();
  const people = usePeople();
  const addSession = useAddGuidanceSession();

  const learnerOptions = useMemo(() => {
    const byPerson = new Map(
      (people.data?.items ?? []).map((p) => [p.id, p.preferredName ?? p.legalName]),
    );
    return (learners.data?.items ?? []).map((l) => ({
      value: l.id,
      label: byPerson.get(l.personId) ?? t("m61.patient.learner"),
    }));
  }, [learners.data, people.data, t]);

  const [learnerId, setLearnerId] = useState("");
  const [at, setAt] = useState(() => toLocalDateTimeInput(0));
  const [topic, setTopic] = useState("");
  const [notes, setNotes] = useState("");
  const [nextStep, setNextStep] = useState("");
  const [fieldErrors, setFieldErrors] = useState<AddErrors>({});
  const [submitError, setSubmitError] = useState<MessageKey | null>(null);

  const effectiveLearnerId = learnerId || learnerOptions[0]?.value || "";

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!online) return setSubmitError("m67.action.offline");

    const errors: AddErrors = {};
    const atIso = parseLocalDateTimeIso(at);
    if (!effectiveLearnerId) errors.learnerId = "m67.guidance.form.learnerRequired";
    if (!atIso) errors.at = "m67.guidance.form.atRequired";
    if (!topic.trim()) errors.topic = "m67.guidance.form.topicRequired";
    if (Object.keys(errors).length > 0 || !atIso)
      return (setFieldErrors(errors), setSubmitError(null));

    const parsed = GuidanceSessionInputSchema.safeParse({
      learnerId: effectiveLearnerId,
      at: atIso,
      topic: topic.trim(),
      notes: notes.trim() || null,
      nextStep: nextStep.trim() || null,
    });
    if (!parsed.success) return setSubmitError("m67.action.invalid");

    setFieldErrors({});
    setSubmitError(null);
    try {
      await addSession.mutateAsync(parsed.data);
      onClose();
      onSuccess("m67.guidance.addedNotice");
    } catch (err) {
      const paths = serverFieldPaths(err);
      const next: AddErrors = {};
      if (paths.has("learnerId")) next.learnerId = "m67.guidance.form.learnerRequired";
      if (paths.has("at")) next.at = "m67.guidance.form.atRequired";
      if (paths.has("topic")) next.topic = "m67.guidance.form.topicRequired";
      if (Object.keys(next).length > 0) return (setFieldErrors(next), setSubmitError(null));
      setSubmitError(m67ErrorKey(err));
    }
  }

  return (
    <form noValidate onSubmit={(event) => void handleSubmit(event)} className="space-y-3">
      <Select
        label={t("m67.guidance.form.learner")}
        options={learnerOptions}
        value={effectiveLearnerId}
        required
        className="min-h-11"
        onChange={(e) => setLearnerId(e.target.value)}
        {...(fieldErrors.learnerId ? { error: t(fieldErrors.learnerId) } : {})}
      />
      <Input
        type="datetime-local"
        label={t("m67.guidance.form.at")}
        value={at}
        required
        className="min-h-11"
        onChange={(e) => setAt(e.target.value)}
        {...(fieldErrors.at ? { error: t(fieldErrors.at) } : {})}
      />
      <Input
        label={t("m67.guidance.form.topic")}
        value={topic}
        required
        className="min-h-11"
        onChange={(e) => setTopic(e.target.value)}
        {...(fieldErrors.topic ? { error: t(fieldErrors.topic) } : {})}
      />
      <NotesField id="m67-guidance-add-notes" value={notes} onChange={setNotes} />
      <Input
        label={t("m67.guidance.form.nextStep")}
        value={nextStep}
        className="min-h-11"
        onChange={(e) => setNextStep(e.target.value)}
      />
      {submitError && (
        <p role="alert" className="text-body-sm text-danger-text">
          {t(submitError)}
        </p>
      )}
      <GuidanceFooter online={online} pending={addSession.isPending} onCancel={onClose} />
    </form>
  );
}

/** Online-only add career guidance session dialog (`m67.placement.manage`). */
export function AddGuidanceDialog({ onNotice }: { readonly onNotice: (key: MessageKey) => void }) {
  const t = useText();
  const online = useOnline();
  const canManage = useM67Permission("m67.placement.manage");
  const [open, setOpen] = useState(false);

  if (!canManage) return null;

  return (
    <Modal
      open={open}
      onOpenChange={setOpen}
      trigger={
        <Button type="button" variant="primary" className="min-h-11" disabled={!online}>
          {t("m67.guidance.add")}
        </Button>
      }
      title={t("m67.guidance.addTitle")}
    >
      {open && <AddGuidanceForm onClose={() => setOpen(false)} onSuccess={onNotice} />}
    </Modal>
  );
}

/**
 * Online-only edit guidance session dialog (`m67.placement.manage`).
 * Shown only when the session's counsellor matches the viewer's active staff profile.
 */
export function EditGuidanceDialog({
  session,
  onNotice,
}: {
  readonly session: GuidanceSession;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const online = useOnline();
  const canManage = useM67Permission("m67.placement.manage");
  const ownStaffId = useOwnStaffProfileId();
  const updateSession = useUpdateGuidanceSession();
  const [open, setOpen] = useState(false);
  const [notes, setNotes] = useState(session.notes ?? "");
  const [nextStep, setNextStep] = useState(session.nextStep ?? "");
  const [submitError, setSubmitError] = useState<MessageKey | null>(null);

  if (!canManage || ownStaffId === null || session.counsellorStaffProfileId !== ownStaffId)
    return null;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!online) return setSubmitError("m67.action.offline");
    const parsed = GuidanceSessionPatchSchema.safeParse({
      notes: notes.trim() || null,
      nextStep: nextStep.trim() || null,
    });
    if (!parsed.success) return setSubmitError("m67.action.invalid");
    setSubmitError(null);
    try {
      await updateSession.mutateAsync({ sessionId: session.id, input: parsed.data });
      setOpen(false);
      onNotice("m67.guidance.updatedNotice");
    } catch (err) {
      setSubmitError(m67ErrorKey(err));
    }
  }

  return (
    <Modal
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) {
          setNotes(session.notes ?? "");
          setNextStep(session.nextStep ?? "");
          setSubmitError(null);
        }
      }}
      trigger={
        <Button type="button" variant="secondary" size="sm" className="min-h-11" disabled={!online}>
          {t("m67.action.edit")}
        </Button>
      }
      title={t("m67.guidance.editTitle")}
    >
      {open && (
        <form noValidate onSubmit={(event) => void handleSubmit(event)} className="space-y-3">
          <NotesField id={`m67-guidance-notes-${session.id}`} value={notes} onChange={setNotes} />
          <Input
            label={t("m67.guidance.form.nextStep")}
            value={nextStep}
            className="min-h-11"
            onChange={(e) => setNextStep(e.target.value)}
          />
          {submitError && (
            <p role="alert" className="text-body-sm text-danger-text">
              {t(submitError)}
            </p>
          )}
          <GuidanceFooter
            online={online}
            pending={updateSession.isPending}
            onCancel={() => setOpen(false)}
          />
        </form>
      )}
    </Modal>
  );
}
