import {
  CollectorKindSchema,
  PickupVerificationSchema,
  ReunificationInputSchema,
  type CollectorKind,
  type PickupVerification,
} from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import {
  personName,
  useMusterEntries,
  useNamesOfLearners,
  type useRecordReunification,
} from "@nexus/services";
import { Select } from "@nexus/ui-core";
import { useState, type FormEvent } from "react";
import { camel } from "../m38/SupportPlanList";
import { CollectorSelect } from "./CollectorSelect";
import { ActionModal, DialogFooter, serverFieldPaths } from "./EventActions";
import { m85ErrorKey, useM85Permission } from "./EventsTab";

export type ReunificationRecordMutation = ReturnType<typeof useRecordReunification>;

type FieldName = "learnerId" | "collectorRefId";
type FieldErrors = Partial<Record<FieldName, MessageKey>>;

/** Learners on the roll of this event; asked for before the dialog opens, so that they are there without a network. */
function useRollLearners(eventId: string, enabled = true) {
  const muster = useMusterEntries({ eventId, personKind: "learner", latest: true });
  const profiles = (muster.data?.items ?? []).map((entry) => entry.personRefId);
  return useNamesOfLearners(profiles, enabled, "roleProfileIds");
}

function ReleaseFields({
  eventId,
  record,
  onClose,
  onNotice,
}: {
  readonly eventId: string;
  readonly record: ReunificationRecordMutation;
  readonly onClose: () => void;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const { learners, people } = useRollLearners(eventId);
  const [learnerId, setLearnerId] = useState("");
  const [collectorKind, setCollectorKind] = useState<CollectorKind>("guardian");
  const [collectorRefId, setCollectorRefId] = useState("");
  const [verification, setVerification] = useState<PickupVerification>("photo_id");
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [submitError, setSubmitError] = useState<MessageKey | null>(null);

  const selectedLearner = learners.get(learnerId);
  const needsCollector = collectorKind === "guardian" || collectorKind === "authorised_person";

  const learnerOptions = [...learners.values()]
    .map((l) => {
      const person = people.get(l.personId);
      return {
        value: l.id,
        label: person ? `${personName(person)} (${l.learnerNumber})` : l.learnerNumber,
      };
    })
    .sort((a, b) => a.label.localeCompare(b.label));
  const collectorKindOptions = CollectorKindSchema.options.map((v) => ({
    value: v,
    label: t(`m85.reunification.collector.${camel(v)}`),
  }));
  const verificationOptions = PickupVerificationSchema.options.map((v) => ({
    value: v,
    label: t(`m85.reunification.verification.${camel(v)}`),
  }));

  function applyPaths(paths: ReadonlySet<string>): boolean {
    const next: FieldErrors = {};
    if (paths.has("learnerId")) next.learnerId = "m85.reunification.release.learnerRequired";
    if (paths.has("collectorRefId")) {
      next.collectorRefId = "m85.reunification.release.collectorRequired";
    }
    setFieldErrors(next);
    return Object.keys(next).length > 0;
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const localErrors: FieldErrors = {};
    if (!selectedLearner) localErrors.learnerId = "m85.reunification.release.learnerRequired";
    if (needsCollector && !collectorRefId) {
      localErrors.collectorRefId = "m85.reunification.release.collectorRequired";
    }
    if (Object.keys(localErrors).length > 0) {
      setFieldErrors(localErrors);
      setSubmitError(null);
      return;
    }

    const parsed = ReunificationInputSchema.safeParse({
      eventId,
      learnerId: selectedLearner!.id,
      collectorKind,
      collectorRefId: needsCollector ? collectorRefId : null,
      verification,
      releasedAt: new Date().toISOString(),
      clientId: globalThis.crypto.randomUUID(),
      deviceId: null,
    });
    if (!parsed.success) {
      const hasField = applyPaths(new Set(parsed.error.issues.map((i) => String(i.path[0] ?? ""))));
      setSubmitError(hasField ? null : "m85.action.invalid");
      return;
    }

    setFieldErrors({});
    setSubmitError(null);
    try {
      const result = await record.mutateAsync(parsed.data);
      onClose();
      onNotice(result.queued ? "m85.offline.queued" : "m85.reunification.recorded");
    } catch (err) {
      if (!applyPaths(serverFieldPaths(err))) {
        setSubmitError(m85ErrorKey(err, { allowOffline: true }));
      }
    }
  }

  return (
    <form noValidate onSubmit={(e) => void handleSubmit(e)} className="space-y-3">
      <Select
        label={t("m85.reunification.release.learner")}
        placeholder={t("m85.reunification.release.learnerPlaceholder")}
        options={learnerOptions}
        value={learnerId}
        required
        className="min-h-11"
        onChange={(e) => {
          setLearnerId(e.target.value);
          setCollectorRefId("");
          setFieldErrors({});
          setSubmitError(null);
        }}
        {...(fieldErrors.learnerId ? { error: t(fieldErrors.learnerId) } : {})}
      />
      <Select
        label={t("m85.reunification.release.collectorKind")}
        options={collectorKindOptions}
        value={collectorKind}
        className="min-h-11"
        onChange={(e) => {
          setCollectorKind(e.target.value as CollectorKind);
          setCollectorRefId("");
          setFieldErrors((prev) => ({ ...prev, collectorRefId: undefined }));
          setSubmitError(null);
        }}
      />
      {selectedLearner && needsCollector && (
        <CollectorSelect
          learnerPersonId={selectedLearner.personId}
          collectorKind={collectorKind}
          value={collectorRefId}
          error={fieldErrors.collectorRefId}
          onChange={(next) => {
            setCollectorRefId(next);
            setFieldErrors((prev) => ({ ...prev, collectorRefId: undefined }));
            setSubmitError(null);
          }}
        />
      )}
      <Select
        label={t("m85.reunification.release.verification")}
        options={verificationOptions}
        value={verification}
        className="min-h-11"
        onChange={(e) => setVerification(e.target.value as PickupVerification)}
      />
      {submitError && (
        <p role="alert" className="text-body-sm text-danger-text">
          {t(submitError)}
        </p>
      )}
      <DialogFooter
        busy={record.isPending}
        cancelLabel={t("common.cancel")}
        submitLabel={
          record.isPending ? t("m85.action.saving") : t("m85.reunification.release.submit")
        }
        onCancel={onClose}
      />
    </form>
  );
}

/**
 * L3 offline-capable child reunification release modal (`m85.muster.record`, D192 rule 1).
 * A person releases each child to a verified collector; never echoes names in notices (V-7).
 */
export function ReleaseDialog({
  eventId,
  disabled,
  record,
  onNotice,
}: {
  readonly eventId: string;
  readonly disabled: boolean;
  readonly record: ReunificationRecordMutation;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const canRecord = useM85Permission("m85.muster.record");
  const [open, setOpen] = useState(false);
  useRollLearners(eventId, canRecord);

  if (!canRecord) return null;

  return (
    <ActionModal
      open={open}
      onOpenChange={setOpen}
      variant="primary"
      disabled={disabled}
      label={t("m85.reunification.release.open")}
      title={t("m85.reunification.release.title")}
      description={t("m85.reunification.release.description")}
    >
      <ReleaseFields
        eventId={eventId}
        record={record}
        onClose={() => setOpen(false)}
        onNotice={onNotice}
      />
    </ActionModal>
  );
}
