import {
  CollectorKindSchema,
  PickupVerificationSchema,
  ReunificationInputSchema,
  type CollectorKind,
  type PickupVerification,
} from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import {
  useAuthorisedPickups,
  useGuardianRelationships,
  useLearners,
  useMusterEntries,
  usePeople,
  type useRecordReunification,
} from "@nexus/services";
import { Select } from "@nexus/ui-core";
import { useState, type FormEvent } from "react";
import { useRuntime } from "../../app/TenantRuntime";
import { camel } from "../m38/SupportPlanList";
import { ActionModal, DialogFooter, serverFieldPaths } from "./EventActions";
import { m85ErrorKey, useM85Permission } from "./EventsTab";

export type ReunificationRecordMutation = ReturnType<typeof useRecordReunification>;

type FieldName = "learnerId" | "collectorRefId";
type FieldErrors = Partial<Record<FieldName, MessageKey>>;

function todayInZone(timeZone: string): string {
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone }).format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

function CollectorSelect({
  learnerPersonId,
  collectorKind,
  value,
  error,
  peopleNames,
  onChange,
}: {
  readonly learnerPersonId: string;
  readonly collectorKind: "guardian" | "authorised_person";
  readonly value: string;
  readonly error: MessageKey | undefined;
  readonly peopleNames: ReadonlyMap<string, string>;
  readonly onChange: (next: string) => void;
}) {
  const t = useText();
  const { timeZone } = useRuntime();
  const today = todayInZone(timeZone);
  const guardians = useGuardianRelationships(learnerPersonId);
  const pickups = useAuthorisedPickups(learnerPersonId);

  const options =
    collectorKind === "guardian"
      ? (guardians.data?.items ?? [])
          .filter(
            (row) =>
              row.learnerPersonId === learnerPersonId &&
              row.pickupRight === "allowed" &&
              row.effectiveFrom <= today &&
              (row.effectiveTo === null || row.effectiveTo >= today),
          )
          .map((row) => ({
            value: row.guardianPersonId,
            label: peopleNames.get(row.guardianPersonId) ?? row.guardianPersonId,
          }))
      : (pickups.data?.items ?? [])
          .filter(
            (row) =>
              row.learnerPersonId === learnerPersonId &&
              row.validFrom <= today &&
              (row.validTo === null || row.validTo >= today),
          )
          .map((row) => ({
            value: row.id,
            label: `${row.name} (${row.relationshipLabel})`,
          }));

  return (
    <Select
      label={t("m85.reunification.release.collector")}
      placeholder={t("m85.reunification.release.collectorPlaceholder")}
      options={options}
      value={value}
      required
      className="min-h-11"
      onChange={(e) => onChange(e.target.value)}
      {...(error ? { error: t(error) } : {})}
    />
  );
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
  const muster = useMusterEntries({ eventId, personKind: "learner", latest: true });
  const learners = useLearners();
  const people = usePeople();
  const [learnerId, setLearnerId] = useState("");
  const [collectorKind, setCollectorKind] = useState<CollectorKind>("guardian");
  const [collectorRefId, setCollectorRefId] = useState("");
  const [verification, setVerification] = useState<PickupVerification>("photo_id");
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [submitError, setSubmitError] = useState<MessageKey | null>(null);

  const peopleNames = new Map(
    (people.data?.items ?? []).map((p) => [p.id, p.preferredName ?? p.legalName]),
  );
  const musterProfiles = new Set((muster.data?.items ?? []).map((entry) => entry.personRefId));
  const rollLearners = (learners.data?.items ?? []).filter((l) =>
    musterProfiles.has(l.roleProfileId),
  );
  const selectedLearner = rollLearners.find((l) => l.id === learnerId);
  const needsCollector = collectorKind === "guardian" || collectorKind === "authorised_person";

  const learnerOptions = rollLearners.map((l) => ({
    value: l.id,
    label: peopleNames.get(l.personId)
      ? `${peopleNames.get(l.personId)} (${l.learnerNumber})`
      : l.learnerNumber,
  }));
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
          peopleNames={peopleNames}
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
