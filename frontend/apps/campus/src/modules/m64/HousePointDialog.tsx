import { HousePointInputSchema, type House, type HousePoint } from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useAwardHousePoints, useCampusEvents, useLearners, usePeople } from "@nexus/services";
import { Button, Input, Modal, Select } from "@nexus/ui-core";
import { useMemo, useState, type FormEvent } from "react";
import { useOnline } from "../../app/RouteGuard";
import { m64ErrorKey, serverFieldPaths, useM64Permission } from "./actionError";

type FieldName = "houseId" | "points" | "reason";
type FieldErrors = Partial<Record<FieldName, MessageKey>>;

const FIELD_KEYS: Readonly<Record<FieldName, MessageKey>> = {
  houseId: "m64.houses.form.houseRequired",
  points: "m64.houses.form.pointsInvalid",
  reason: "m64.houses.form.reasonRequired",
};

function HousePointForm({
  houses,
  correctionOf,
  onClose,
  onSuccess,
}: {
  readonly houses: readonly House[];
  readonly correctionOf?: HousePoint;
  readonly onClose: () => void;
  readonly onSuccess: () => void;
}) {
  const t = useText();
  const online = useOnline();
  const learners = useLearners();
  const people = usePeople();
  const events = useCampusEvents();
  const award = useAwardHousePoints();

  const activeHouses = useMemo(() => houses.filter((h) => h.active), [houses]);
  const [houseId, setHouseId] = useState(correctionOf?.houseId ?? "");
  const [pointsText, setPointsText] = useState(correctionOf ? String(-correctionOf.points) : "10");
  const [reason, setReason] = useState(correctionOf ? t("m64.houses.correct.defaultReason") : "");
  const [learnerId, setLearnerId] = useState(correctionOf?.learnerId ?? "");
  const [eventId, setEventId] = useState(correctionOf?.eventId ?? "");
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [submitError, setSubmitError] = useState<MessageKey | null>(null);

  const effectiveHouseId = houseId || activeHouses[0]?.id || "";

  const learnerOptions = useMemo(() => {
    const names = new Map(
      (people.data?.items ?? []).map((p) => [p.id, p.preferredName ?? p.legalName]),
    );
    return [
      { value: "", label: t("m64.houses.form.none") },
      ...(learners.data?.items ?? []).map((l) => ({
        value: l.id,
        label: names.get(l.personId) ?? t("m64.club.member.form.learner"),
      })),
    ];
  }, [learners.data, people.data, t]);

  const eventOptions = useMemo(
    () => [
      { value: "", label: t("m64.houses.form.none") },
      ...(events.data?.items ?? []).map((ev) => ({ value: ev.id, label: ev.title })),
    ],
    [events.data, t],
  );

  const clear = (field: FieldName) => (
    setFieldErrors((prev) => ({ ...prev, [field]: undefined })),
    setSubmitError(null)
  );

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!online) return setSubmitError("m64.action.offline");

    const errors: FieldErrors = {};
    if (!effectiveHouseId) errors.houseId = "m64.houses.form.houseRequired";
    const trimmedPts = pointsText.trim();
    const pts = /^-?\d+$/.test(trimmedPts) ? Number(trimmedPts) : NaN;
    if (!Number.isInteger(pts) || pts === 0 || pts < -500 || pts > 500) {
      errors.points = "m64.houses.form.pointsInvalid";
    }
    if (!reason.trim()) errors.reason = "m64.houses.form.reasonRequired";
    if (Object.keys(errors).length > 0) return (setFieldErrors(errors), setSubmitError(null));

    const parsed = HousePointInputSchema.safeParse({
      houseId: effectiveHouseId,
      points: pts,
      reason: reason.trim(),
      learnerId: learnerId === "" ? null : learnerId,
      eventId: eventId === "" ? null : eventId,
    });
    if (!parsed.success) return setSubmitError("m64.action.invalid");

    setFieldErrors({});
    setSubmitError(null);
    try {
      await award.mutateAsync(parsed.data);
      onClose();
      onSuccess();
    } catch (err) {
      const next: FieldErrors = {};
      for (const path of serverFieldPaths(err)) {
        if (path in FIELD_KEYS) next[path as FieldName] = FIELD_KEYS[path as FieldName];
      }
      if (Object.keys(next).length > 0) return (setFieldErrors(next), setSubmitError(null));
      setSubmitError(m64ErrorKey(err));
    }
  }

  return (
    <form noValidate onSubmit={(e) => void handleSubmit(e)} className="space-y-3">
      <Select
        label={t("m64.houses.form.house")}
        options={activeHouses.map((h) => ({ value: h.id, label: h.name }))}
        value={effectiveHouseId}
        required
        className="min-h-11"
        onChange={(e) => (setHouseId(e.target.value), clear("houseId"))}
        {...(fieldErrors.houseId ? { error: t(fieldErrors.houseId) } : {})}
      />
      <Input
        type="text"
        inputMode="numeric"
        label={t("m64.houses.form.points")}
        value={pointsText}
        required
        className="min-h-11"
        onChange={(e) => (setPointsText(e.target.value), clear("points"))}
        {...(fieldErrors.points ? { error: t(fieldErrors.points) } : {})}
      />
      <Input
        type="text"
        label={t("m64.houses.form.reason")}
        value={reason}
        required
        maxLength={200}
        className="min-h-11"
        onChange={(e) => (setReason(e.target.value), clear("reason"))}
        {...(fieldErrors.reason ? { error: t(fieldErrors.reason) } : {})}
      />
      <div className="grid gap-3 sm:grid-cols-2">
        <Select
          label={t("m64.houses.form.learner")}
          options={learnerOptions}
          value={learnerId}
          className="min-h-11"
          onChange={(e) => setLearnerId(e.target.value)}
        />
        <Select
          label={t("m64.houses.form.event")}
          options={eventOptions}
          value={eventId}
          className="min-h-11"
          onChange={(e) => setEventId(e.target.value)}
        />
      </div>
      {!online && <p className="text-body-sm text-text-secondary">{t("m64.action.offline")}</p>}
      {submitError && (
        <p role="alert" className="text-body-sm text-danger-text">
          {t(submitError)}
        </p>
      )}
      <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
        <Button
          variant="secondary"
          className="min-h-11"
          disabled={award.isPending}
          onClick={onClose}
        >
          {t("common.cancel")}
        </Button>
        <Button
          type="submit"
          variant="primary"
          className="min-h-11"
          disabled={!online || award.isPending || activeHouses.length === 0}
        >
          {award.isPending ? t("m64.action.saving") : t("m64.houses.form.save")}
        </Button>
      </div>
    </form>
  );
}

/**
 * Online-only award / correction house points dialog (`m64.housepoints.award` or `m64.events.manage`).
 * Corrections append a new opposite-sign entry; notices never echo reasons or names (V-7).
 */
export function HousePointDialog({
  houses,
  correctionOf,
  onNotice,
}: {
  readonly houses: readonly House[];
  readonly correctionOf?: HousePoint;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const online = useOnline();
  const canManage = useM64Permission("m64.events.manage");
  const canAward = useM64Permission("m64.housepoints.award");
  const [open, setOpen] = useState(false);

  if (!canManage && !canAward) return null;
  const isCorrection = correctionOf !== undefined;

  return (
    <Modal
      open={open}
      onOpenChange={setOpen}
      trigger={
        <Button
          type="button"
          variant={isCorrection ? "secondary" : "primary"}
          size={isCorrection ? "sm" : "md"}
          className="min-h-11"
          disabled={!online}
        >
          {t(isCorrection ? "m64.houses.correct.open" : "m64.houses.award.open")}
        </Button>
      }
      title={t(isCorrection ? "m64.houses.correct.title" : "m64.houses.award.title")}
      description={t(
        isCorrection ? "m64.houses.correct.description" : "m64.houses.award.description",
      )}
    >
      {open && (
        <HousePointForm
          houses={houses}
          {...(correctionOf ? { correctionOf } : {})}
          onClose={() => setOpen(false)}
          onSuccess={() => onNotice(isCorrection ? "m64.houses.corrected" : "m64.houses.awarded")}
        />
      )}
    </Modal>
  );
}
