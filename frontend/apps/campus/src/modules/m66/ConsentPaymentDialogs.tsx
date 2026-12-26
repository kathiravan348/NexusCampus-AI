import {
  TripConsentInputSchema,
  type ConsentDecision,
  type Trip,
  type TripConsent,
} from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useLearners, usePeople, useRecordTripConsent } from "@nexus/services";
import { Button, Modal, Select, Switch } from "@nexus/ui-core";
import { useMemo, useState, type FormEvent, type ReactNode } from "react";
import { useOnline } from "../../app/RouteGuard";
import { camel } from "../m38/SupportPlanList";
import { TimeQueryState } from "../m49/StaffPicker";
import { m66ErrorKey, useM66Permission } from "./actionError";
import { ConsentChanges, useConsentChanges } from "./ConsentChanges";
import { RiskFooter as Footer } from "./RiskDialogs";

export const isFamilyTrip = (tr: Trip) =>
  (tr.status === "open_for_consent" || tr.status === "confirmed") && tr.learnerIds.length > 0;

type LearnerSelProps = {
  readonly learnerIds: readonly string[];
  readonly value: string;
  readonly onChange: (id: string) => void;
};

function LearnerSelectWithNames({ learnerIds, value, onChange }: LearnerSelProps) {
  const t = useText();
  const learners = useLearners();
  const people = usePeople();
  const options = useMemo(() => {
    const pNames = new Map(
      (people.data?.items ?? []).map((p) => [p.id, p.preferredName ?? p.legalName]),
    );
    const lNames = new Map((learners.data?.items ?? []).map((l) => [l.id, pNames.get(l.personId)]));
    return learnerIds.map((id) => ({
      value: id,
      label: lNames.get(id) ?? t("m61.patient.learner"),
    }));
  }, [learnerIds, learners.data, people.data, t]);
  return (
    <Select
      label={t("m66.consent.form.learner")}
      options={options}
      value={value}
      required
      className="min-h-11"
      onChange={(e) => onChange(e.target.value)}
    />
  );
}

export function LearnerSelectField(props: LearnerSelProps) {
  const t = useText();
  if (useM66Permission("m13.learner.read")) return <LearnerSelectWithNames {...props} />;
  return (
    <Select
      label={t("m66.consent.form.learner")}
      options={props.learnerIds.map((id) => ({ value: id, label: t("m61.patient.learner") }))}
      value={props.value}
      required
      className="min-h-11"
      onChange={(e) => props.onChange(e.target.value)}
    />
  );
}

export function ActionModal(props: {
  readonly labelKey: MessageKey;
  readonly titleKey: MessageKey;
  readonly variant?: "primary" | "secondary";
  readonly size?: "sm" | "md";
  readonly children: (close: () => void) => ReactNode;
}) {
  const t = useText();
  const online = useOnline();
  const [open, setOpen] = useState(false);
  return (
    <Modal
      open={open}
      onOpenChange={setOpen}
      trigger={
        <Button
          type="button"
          variant={props.variant ?? "primary"}
          size={props.size ?? "md"}
          className="min-h-11"
          disabled={!online}
        >
          {t(props.labelKey)}
        </Button>
      }
      title={t(props.titleKey)}
    >
      {open && props.children(() => setOpen(false))}
    </Modal>
  );
}

function ConsentForm(props: {
  readonly trips: readonly Trip[];
  readonly onClose: () => void;
  readonly onSuccess: (key: MessageKey) => void;
}) {
  const { trips, onClose, onSuccess } = props;
  const t = useText();
  const online = useOnline();
  const recordConsent = useRecordTripConsent();
  const [tripId, setTripId] = useState("");
  const [learnerId, setLearnerId] = useState("");
  const [decision, setDecision] = useState<Exclude<ConsentDecision, "withdrawn">>("given");
  const [medicalNoteShared, setMedicalNoteShared] = useState(false);
  const [error, setError] = useState<MessageKey | null>(null);

  const effTrip = trips.find((x) => x.id === tripId) ?? trips[0]!;
  const effLearnerId = effTrip.learnerIds.includes(learnerId)
    ? learnerId
    : (effTrip.learnerIds[0] ?? "");
  const changes = useConsentChanges(effTrip, effLearnerId);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!online) return setError("m66.action.offline");
    if (!effLearnerId) return setError("m66.action.invalid");
    const parsed = TripConsentInputSchema.safeParse({
      tripId: effTrip.id,
      tripVersion: effTrip.currentVersion,
      learnerId: effLearnerId,
      guardianPersonId: null,
      decision,
      medicalNoteShared,
      signatureMethod: "portal_click",
      paperFileId: null,
    });
    if (!parsed.success) return setError("m66.action.invalid");
    setError(null);
    try {
      await recordConsent.mutateAsync(parsed.data);
      onClose();
      onSuccess("m66.consent.recorded");
    } catch (err) {
      setError(m66ErrorKey(err));
    }
  }

  return (
    <form noValidate onSubmit={(e) => void handleSubmit(e)} className="space-y-3">
      <Select
        label={t("m66.consent.form.trip")}
        options={trips.map((tr) => ({ value: tr.id, label: tr.title }))}
        value={effTrip.id}
        required
        className="min-h-11"
        onChange={(e) => (setTripId(e.target.value), setLearnerId(""))}
      />
      <LearnerSelectField
        learnerIds={effTrip.learnerIds}
        value={effLearnerId}
        onChange={setLearnerId}
      />
      {changes.changed &&
        (changes.before && changes.now && changes.loaded ? (
          <ConsentChanges before={changes.before} now={changes.now} />
        ) : (
          <TimeQueryState query={changes.query} />
        ))}
      <Select
        label={t("m66.consent.form.decision")}
        options={(["given", "refused"] as const).map((v) => ({
          value: v,
          label: t(`m66.consent.decision.${camel(v)}`),
        }))}
        value={decision}
        className="min-h-11"
        onChange={(e) => setDecision(e.target.value as Exclude<ConsentDecision, "withdrawn">)}
      />
      <div className="flex min-h-11 items-center">
        <Switch
          label={t("m66.consent.form.medicalNoteShared")}
          checked={medicalNoteShared}
          onCheckedChange={setMedicalNoteShared}
        />
      </div>
      {error && (
        <p role="alert" className="text-body-sm text-danger-text">
          {t(error)}
        </p>
      )}
      <Footer
        online={online}
        pending={recordConsent.isPending || !changes.loaded}
        submitKey="m66.consent.form.submit"
        onClose={onClose}
      />
    </form>
  );
}

/** Online-only guardian consent dialog (`m66.consent.give`, own learners on open/confirmed trips). */
export function GiveConsentDialog({
  trips,
  onNotice,
}: {
  readonly trips: readonly Trip[];
  readonly onNotice: (key: MessageKey) => void;
}) {
  const canConsent = useM66Permission("m66.consent.give");
  const eligible = useMemo(
    () =>
      trips
        .map((trip) => ({ ...trip, learnerIds: trip.consentLearnerIds ?? [] }))
        .filter(isFamilyTrip),
    [trips],
  );
  if (!canConsent || eligible.length === 0) return null;
  return (
    <ActionModal labelKey="m66.consent.give" titleKey="m66.consent.giveTitle">
      {(close) => <ConsentForm trips={eligible} onClose={close} onSuccess={onNotice} />}
    </ActionModal>
  );
}

/** Online-only guardian withdraw consent dialog (`m66.consent.give`, current version of open/confirmed trip). */
export function WithdrawConsentDialog(props: {
  readonly consent: TripConsent;
  readonly trip?: Trip;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const { consent, trip, onNotice } = props;
  const t = useText();
  const online = useOnline();
  const canConsent = useM66Permission("m66.consent.give");
  const recordConsent = useRecordTripConsent();
  const [error, setError] = useState<MessageKey | null>(null);
  const eligible =
    canConsent &&
    trip !== undefined &&
    isFamilyTrip(trip) &&
    consent.decision === "given" &&
    consent.tripVersion === trip.currentVersion &&
    (trip.consentLearnerIds ?? []).includes(consent.learnerId);
  if (!eligible) return null;

  async function handleWithdraw(close: () => void) {
    if (!online) return setError("m66.action.offline");
    setError(null);
    try {
      await recordConsent.mutateAsync({
        tripId: consent.tripId,
        tripVersion: consent.tripVersion,
        learnerId: consent.learnerId,
        guardianPersonId: null,
        decision: "withdrawn",
        medicalNoteShared: false,
        signatureMethod: "portal_click",
        paperFileId: null,
      });
      close();
      onNotice("m66.consent.withdrawn");
    } catch (err) {
      setError(m66ErrorKey(err));
    }
  }

  return (
    <ActionModal
      labelKey="m66.consent.withdraw"
      titleKey="m66.consent.withdrawTitle"
      variant="secondary"
      size="sm"
    >
      {(close) => (
        <div className="space-y-4">
          <p className="text-body-sm text-text-secondary">{t("m66.consent.withdrawBody")}</p>
          {error && (
            <p role="alert" className="text-body-sm text-danger-text">
              {t(error)}
            </p>
          )}
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button
              type="button"
              variant="secondary"
              className="min-h-11"
              disabled={recordConsent.isPending}
              onClick={close}
            >
              {t("common.cancel")}
            </Button>
            <Button
              type="button"
              variant="danger"
              className="min-h-11"
              disabled={!online || recordConsent.isPending}
              onClick={() => void handleWithdraw(close)}
            >
              {recordConsent.isPending ? t("m66.action.saving") : t("m66.consent.withdraw")}
            </Button>
          </div>
        </div>
      )}
    </ActionModal>
  );
}
