import type {
  HandoverCollectorKind,
  HandoverVerification,
  JourneyView,
  MovementKind,
  TripMovementsView,
} from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { NeedsConnectionError, useRecordTripMovement, useThisDeviceId } from "@nexus/services";
import { Button, Modal, Select } from "@nexus/ui-core";
import { useMemo, useState, type FormEvent } from "react";
import { useOnline } from "../../app/RouteGuard";
import { camel } from "../m38/SupportPlanList";
import { m66ErrorKey } from "./actionError";

const KINDS: readonly MovementKind[] = [
  "not_travelling",
  "joined",
  "handed_over",
  "hospital",
  "returned",
];
const VERIFICATIONS: readonly Exclude<HandoverVerification, "self_confirmed">[] = [
  "photo_id",
  "password",
  "known_to_staff",
  "pin",
];

/**
 * Dialog to record append-only trip movements (NEX-834): not travelling, joined, handover
 * (online-only collector verification or adult self-leave), hospital (learner + named staff,
 * zero diagnosis/free text), and returned.
 */
export function MovementDialog({
  journey,
  movements,
  onNotice,
}: {
  readonly journey: JourneyView;
  readonly movements: TripMovementsView;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const online = useOnline();
  const deviceId = useThisDeviceId();
  const record = useRecordTripMovement();
  const [open, setOpen] = useState(false);
  const [kindChoice, setKind] = useState<MovementKind>("joined");
  // Before the trip is confirmed only "not travelling" can be recorded, for a learner without consent.
  const beforeConfirm = movements.tripStatus === "open_for_consent";
  const kinds = beforeConfirm ? KINDS.slice(0, 1) : KINDS;
  const kind = beforeConfirm ? "not_travelling" : kindChoice;
  const [checkpointId, setCheckpointId] = useState(journey.checkpoints[0]?.id ?? "");
  const [personKey, setPersonKey] = useState("");
  const [collectorChoice, setCollectorChoice] = useState("");
  const [verification, setVerification] =
    useState<Exclude<HandoverVerification, "self_confirmed">>("photo_id");
  const [staffId, setStaffId] = useState(movements.staffCallList[0]?.staffProfileId ?? "");
  const [error, setError] = useState<MessageKey | null>(null);

  const canAct =
    movements.canRecord &&
    (beforeConfirm || movements.tripStatus === "confirmed" || movements.tripStatus === "running") &&
    journey.checkpoints.length > 0;

  const people = useMemo(
    () =>
      kind === "handed_over" || kind === "hospital"
        ? journey.participants.filter((p) => p.kind === "learner")
        : journey.participants,
    [journey.participants, kind],
  );
  const selectedPerson =
    people.find((p) => `${p.kind}:${p.refId}` === personKey) ?? people[0] ?? null;

  const learnerAge =
    selectedPerson?.kind === "learner"
      ? movements.learners.find((l) => l.learnerId === selectedPerson.refId)
      : undefined;
  const isAdultLearner = learnerAge !== undefined && !learnerAge.isMinor;

  const collectors = useMemo(() => {
    if (kind !== "handed_over" || !selectedPerson) return [];
    const list = movements.allowedCollectors
      .filter((c) => c.learnerId === selectedPerson.refId)
      .map((c) => ({ value: `${c.collectorKind}:${c.collectorRefId}`, label: c.label }));
    if (isAdultLearner) {
      list.push({ value: "self:", label: t("m66.movements.adultSelf") });
    }
    return list;
  }, [isAdultLearner, kind, movements.allowedCollectors, selectedPerson, t]);

  const effectiveCollector = collectors.some((c) => c.value === collectorChoice)
    ? collectorChoice
    : (collectors[0]?.value ?? "");
  const isSelf = effectiveCollector === "self:";
  const effectiveCp = journey.checkpoints.some((c) => c.id === checkpointId)
    ? checkpointId
    : (journey.checkpoints[0]?.id ?? "");

  if (!canAct) return null;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!selectedPerson || !effectiveCp) return;
    if (kind !== "handed_over" && deviceId === null) {
      setError("m66.rollCall.deviceRequired");
      return;
    }
    if (kind === "handed_over" && !online) {
      setError("m66.movements.handoverOnlineOnly");
      return;
    }
    setError(null);
    let collectorKind: HandoverCollectorKind | undefined;
    let collectorRefId: string | null | undefined;
    let ver: HandoverVerification | undefined;
    if (kind === "handed_over") {
      if (!effectiveCollector) {
        setError("m66.movements.noCollector");
        return;
      }
      if (isSelf) {
        collectorKind = "self";
        collectorRefId = null;
        ver = "self_confirmed";
      } else {
        const idx = effectiveCollector.indexOf(":");
        collectorKind = effectiveCollector.slice(0, idx) as "guardian" | "authorised_person";
        collectorRefId = effectiveCollector.slice(idx + 1);
        ver = verification;
      }
    }
    try {
      const outcome = await record.mutateAsync({
        tripId: movements.tripId,
        tripVersion: movements.tripVersion,
        checkpointId: effectiveCp,
        personKind: selectedPerson.kind,
        personRefId: selectedPerson.refId,
        kind,
        ...(collectorKind
          ? { collectorKind, collectorRefId: collectorRefId ?? null, verification: ver }
          : {}),
        ...(kind === "hospital" ? { accompanyingStaffProfileId: staffId } : {}),
        recordedAt: new Date().toISOString(),
        clientId: globalThis.crypto.randomUUID(),
        ...(deviceId ? { deviceId } : {}),
      });
      setOpen(false);
      onNotice(outcome.queued ? "m66.movements.queued" : "m66.movements.saved");
    } catch (err) {
      if (err instanceof NeedsConnectionError) {
        setError("m66.movements.handoverOnlineOnly");
      } else {
        setError(m66ErrorKey(err, { allowOffline: kind !== "handed_over" }));
      }
    }
  }

  return (
    <>
      <Button
        type="button"
        variant="secondary"
        size="sm"
        className="min-h-11"
        onClick={() => {
          setError(null);
          setOpen(true);
        }}
      >
        {t("m66.movements.record")}
      </Button>
      <Modal open={open} onOpenChange={setOpen} title={t("m66.movements.dialogTitle")} size="md">
        <form onSubmit={(e) => void submit(e)} className="space-y-3">
          {error && (
            <p role="alert" className="text-body-sm text-danger-text">
              {t(error)}
            </p>
          )}
          <Select
            label={t("m66.movements.kindLabel")}
            options={kinds.map((k) => ({ value: k, label: t(`m66.movements.kind.${camel(k)}`) }))}
            value={kind}
            className="min-h-11"
            onChange={(e) => setKind(e.target.value as MovementKind)}
          />
          <Select
            label={t("m66.movements.pointLabel")}
            options={journey.checkpoints.map((c) => ({ value: c.id, label: c.name }))}
            value={effectiveCp}
            className="min-h-11"
            onChange={(e) => setCheckpointId(e.target.value)}
          />
          <Select
            label={t("m66.movements.personLabel")}
            options={people.map((p) => ({ value: `${p.kind}:${p.refId}`, label: p.name }))}
            value={selectedPerson ? `${selectedPerson.kind}:${selectedPerson.refId}` : ""}
            className="min-h-11"
            onChange={(e) => setPersonKey(e.target.value)}
          />
          {kind === "handed_over" && (
            <>
              {!online && (
                <p role="alert" className="text-body-sm text-danger-text">
                  {t("m66.movements.handoverOnlineOnly")}
                </p>
              )}
              <Select
                label={t("m66.movements.collectorLabel")}
                options={collectors}
                value={effectiveCollector}
                className="min-h-11"
                onChange={(e) => setCollectorChoice(e.target.value)}
              />
              {!isSelf && (
                <Select
                  label={t("m66.movements.verificationLabel")}
                  options={VERIFICATIONS.map((v) => ({
                    value: v,
                    label: t(`m66.movements.verification.${camel(v)}`),
                  }))}
                  value={verification}
                  className="min-h-11"
                  onChange={(e) =>
                    setVerification(
                      e.target.value as Exclude<HandoverVerification, "self_confirmed">,
                    )
                  }
                />
              )}
            </>
          )}
          {kind === "hospital" && (
            <>
              <Select
                label={t("m66.movements.accompanyingStaffLabel")}
                options={movements.staffCallList.map((s) => ({
                  value: s.staffProfileId,
                  label: s.name,
                }))}
                value={staffId}
                className="min-h-11"
                onChange={(e) => setStaffId(e.target.value)}
              />
              <p className="text-body-sm text-text-secondary">{t("m66.movements.hospitalHint")}</p>
            </>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="secondary"
              className="min-h-11"
              onClick={() => setOpen(false)}
            >
              {t("common.cancel")}
            </Button>
            <Button
              type="submit"
              className="min-h-11"
              disabled={
                record.isPending || (kind === "handed_over" && (!online || !effectiveCollector))
              }
            >
              {t("common.save")}
            </Button>
          </div>
        </form>
      </Modal>
    </>
  );
}
