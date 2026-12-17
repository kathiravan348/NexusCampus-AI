import {
  GateRestrictionCreateInputSchema,
  GateRestrictionKindSchema,
  type GateRestrictionKind,
} from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useCreateGateRestriction, useLearners, usePeople } from "@nexus/services";
import { Button, Input, Modal, Select, Textarea } from "@nexus/ui-core";
import { useState, type FormEvent } from "react";
import { useOnline } from "../../app/RouteGuard";
import { camel } from "../m38/SupportPlanList";
import { DialogFooter, m60ErrorKey, serverFieldPaths, useM60Permission } from "./PassesTab";

type FieldName = "subjectName" | "learnerId" | "note" | "activeFrom" | "activeTo";
type FieldErrors = Partial<Record<FieldName, MessageKey>>;

const FIELD_KEYS: Readonly<Record<FieldName, MessageKey>> = {
  subjectName: "m60.restriction.create.subjectNameRequired",
  learnerId: "m60.restriction.create.learnerRequired",
  note: "m60.restriction.create.noteRequired",
  activeFrom: "m60.restriction.create.activeFromRequired",
  activeTo: "m60.restriction.create.activeToInvalid",
};

function mapIssues(paths: Iterable<string>): FieldErrors {
  const next: FieldErrors = {};
  for (const path of paths) {
    if (path in FIELD_KEYS) next[path as FieldName] = FIELD_KEYS[path as FieldName];
  }
  return next;
}

function LearnerSelectField({
  value,
  error,
  onChange,
}: {
  readonly value: string;
  readonly error: MessageKey | undefined;
  readonly onChange: (next: string) => void;
}) {
  const t = useText();
  const learners = useLearners();
  const people = usePeople();
  const names = new Map(
    (people.data?.items ?? []).map((p) => [p.id, p.preferredName ?? p.legalName]),
  );
  const options = (learners.data?.items ?? []).map((learner) => ({
    value: learner.id,
    label: names.get(learner.personId)
      ? `${names.get(learner.personId)} (${learner.learnerNumber})`
      : learner.learnerNumber,
  }));

  return (
    <Select
      label={t("m60.restriction.create.learner")}
      placeholder={t("m60.restriction.create.learnerPlaceholder")}
      options={options}
      value={value}
      required
      className="min-h-11"
      onChange={(e) => onChange(e.target.value)}
      {...(error ? { error: t(error) } : {})}
    />
  );
}

function CreateRestrictionFields({
  canReadLearners,
  onClose,
  onSuccess,
}: {
  readonly canReadLearners: boolean;
  readonly onClose: () => void;
  readonly onSuccess: () => void;
}) {
  const t = useText();
  const online = useOnline();
  const create = useCreateGateRestriction();
  const [kind, setKind] = useState<GateRestrictionKind>("deny_entry");
  const [subjectName, setSubjectName] = useState("");
  const [learnerId, setLearnerId] = useState("");
  const [note, setNote] = useState("");
  const [activeFrom, setActiveFrom] = useState(() => new Date().toISOString().slice(0, 10));
  const [activeTo, setActiveTo] = useState("");
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [submitError, setSubmitError] = useState<MessageKey | null>(null);

  const allowedKinds: readonly GateRestrictionKind[] = canReadLearners
    ? GateRestrictionKindSchema.options
    : ["deny_entry"];
  const kindOptions = allowedKinds.map((value) => ({
    value,
    label: t(`m60.restriction.kind.${camel(value)}`),
  }));
  const needsLearner = kind !== "deny_entry";
  const clear = (name: FieldName) => {
    setFieldErrors((prev) => ({ ...prev, [name]: undefined }));
    setSubmitError(null);
  };
  const errProp = (name: FieldName) => (fieldErrors[name] ? { error: t(fieldErrors[name]) } : {});

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!online) return setSubmitError("m60.action.offline");

    const parsed = GateRestrictionCreateInputSchema.safeParse({
      kind,
      subjectName: subjectName.trim(),
      learnerId: needsLearner ? learnerId || null : null,
      note: note.trim(),
      activeFrom,
      activeTo: activeTo.trim() || null,
    });
    if (!parsed.success) {
      const mapped = mapIssues(parsed.error.issues.map((i) => String(i.path[0] ?? "")));
      setFieldErrors(mapped);
      setSubmitError(Object.keys(mapped).length > 0 ? null : "m60.action.invalid");
      return;
    }

    setFieldErrors({});
    setSubmitError(null);
    try {
      await create.mutateAsync(parsed.data);
      onClose();
      onSuccess();
    } catch (err) {
      const mapped = mapIssues(serverFieldPaths(err));
      if (Object.keys(mapped).length > 0) {
        setFieldErrors(mapped);
        setSubmitError(null);
      } else {
        setSubmitError(m60ErrorKey(err));
      }
    }
  }

  return (
    <form noValidate onSubmit={(e) => void handleSubmit(e)} className="space-y-3">
      <Select
        label={t("m60.restriction.create.kind")}
        options={kindOptions}
        value={kind}
        className="min-h-11"
        onChange={(e) => {
          const next = e.target.value as GateRestrictionKind;
          setKind(next);
          if (next === "deny_entry") setLearnerId("");
          clear("learnerId");
        }}
      />
      <Input
        label={t("m60.restriction.create.subjectName")}
        value={subjectName}
        required
        className="min-h-11"
        onChange={(e) => {
          setSubjectName(e.target.value);
          clear("subjectName");
        }}
        {...errProp("subjectName")}
      />
      {canReadLearners && needsLearner && (
        <LearnerSelectField
          value={learnerId}
          error={fieldErrors.learnerId}
          onChange={(next) => {
            setLearnerId(next);
            clear("learnerId");
          }}
        />
      )}
      <Textarea
        label={t("m60.restriction.create.note")}
        value={note}
        required
        maxLength={500}
        onChange={(e) => {
          setNote(e.target.value);
          clear("note");
        }}
        {...errProp("note")}
      />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Input
          type="date"
          label={t("m60.restriction.create.activeFrom")}
          value={activeFrom}
          required
          className="min-h-11"
          onChange={(e) => {
            setActiveFrom(e.target.value);
            clear("activeFrom");
            clear("activeTo");
          }}
          {...errProp("activeFrom")}
        />
        <Input
          type="date"
          label={t("m60.restriction.create.activeTo")}
          description={t("m60.restriction.create.activeToHint")}
          value={activeTo}
          className="min-h-11"
          onChange={(e) => {
            setActiveTo(e.target.value);
            clear("activeTo");
          }}
          {...errProp("activeTo")}
        />
      </div>
      {!online && <p className="text-body-sm text-text-secondary">{t("m60.action.offline")}</p>}
      {submitError && (
        <p role="alert" className="text-body-sm text-danger-text">
          {t(submitError)}
        </p>
      )}
      <DialogFooter
        busy={create.isPending}
        online={online}
        cancelLabel={t("common.cancel")}
        submitLabel={create.isPending ? t("m60.action.saving") : t("m60.restriction.create.submit")}
        onCancel={onClose}
      />
    </form>
  );
}

/** Online-only add gate restriction modal (`m60.visitor.manage`). */
export function RestrictionForm({ onNotice }: { readonly onNotice: (key: MessageKey) => void }) {
  const t = useText();
  const online = useOnline();
  const canManage = useM60Permission("m60.visitor.manage");
  const canReadLearners = useM60Permission("m13.learner.read");
  const [open, setOpen] = useState(false);

  if (!canManage) return null;

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Modal
        open={open}
        onOpenChange={setOpen}
        trigger={
          <Button variant="primary" className="min-h-11" disabled={!online}>
            {t("m60.restriction.create.open")}
          </Button>
        }
        title={t("m60.restriction.create.title")}
        description={t("m60.restriction.create.description")}
      >
        {open && (
          <CreateRestrictionFields
            canReadLearners={canReadLearners}
            onClose={() => setOpen(false)}
            onSuccess={() => onNotice("m60.restriction.created")}
          />
        )}
      </Modal>
      {!online && <p className="text-body-sm text-text-secondary">{t("m60.action.offline")}</p>}
    </div>
  );
}
