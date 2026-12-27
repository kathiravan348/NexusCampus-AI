import {
  BehaviourKindSchema,
  BehaviourPointInputSchema,
  type BehaviourKind,
} from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import type { useAwardBehaviourPoint } from "@nexus/services";
import { Button, Input, Modal, Select, Textarea } from "@nexus/ui-core";
import { useState, type FormEvent, type ReactNode } from "react";
import { LearnerField as FindLearner, useLearnersReady } from "../../app/PersonField";
import { useOnline } from "../../app/RouteGuard";
import { camel } from "../m38/SupportPlanList";
import { m62ErrorKey, m62FieldPaths, useM62Permission } from "./actionError";

export type AwardPointMutation = ReturnType<typeof useAwardBehaviourPoint>;

interface LearnerFieldProps {
  readonly value: string;
  readonly error: MessageKey | undefined;
  readonly onChange: (value: string) => void;
}

function LearnerSelectLoaded({ value, error, onChange }: LearnerFieldProps) {
  const t = useText();
  return (
    <FindLearner
      label={t("m62.point.learnerLabel")}
      placeholder={t("m62.point.learnerPlaceholder")}
      value={value}
      required
      className="min-h-11"
      onChange={(id) => onChange(id)}
      {...(error ? { error: t(error) } : {})}
    />
  );
}

/** Learner picker that avoids unauthorized `/learners` fetches when `m13.learner.read` is absent. */
export function LearnerField(props: LearnerFieldProps) {
  const t = useText();
  if (useM62Permission("m13.learner.read")) return <LearnerSelectLoaded {...props} />;
  return (
    <Input
      label={t("m62.point.learnerLabel")}
      value={props.value}
      required
      className="min-h-11"
      onChange={(e) => props.onChange(e.target.value)}
      {...(props.error ? { error: t(props.error) } : {})}
    />
  );
}

/** Shared M62 form submit / cancel footer and inline alert (no sealed text, V-7). */
export function M62FormFooter({
  pending,
  submitKey,
  submitDisabled,
  error,
  onClose,
}: {
  readonly pending: boolean;
  readonly submitKey: MessageKey;
  readonly submitDisabled?: boolean;
  readonly error: MessageKey | null;
  readonly onClose: () => void;
}) {
  const t = useText();
  return (
    <>
      {error && (
        <p role="alert" className="text-body-sm text-danger-text">
          {t(error)}
        </p>
      )}
      <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
        <Button variant="secondary" className="min-h-11" disabled={pending} onClick={onClose}>
          {t("common.cancel")}
        </Button>
        <Button
          type="submit"
          variant="primary"
          className="min-h-11"
          disabled={pending || submitDisabled}
        >
          {pending ? t("m62.action.saving") : t(submitKey)}
        </Button>
      </div>
    </>
  );
}

/** Shared online-only modal trigger for M62 actions (disables offline with a notice). */
export function OnlineActionModal({
  permission,
  labelKey,
  titleKey,
  descKey,
  variant = "primary",
  children,
}: {
  readonly permission: string;
  readonly labelKey: MessageKey;
  readonly titleKey: MessageKey;
  readonly descKey: MessageKey;
  readonly variant?: "primary" | "secondary";
  readonly children: (close: () => void) => ReactNode;
}) {
  const t = useText();
  const allowed = useM62Permission(permission);
  const online = useOnline();
  const [open, setOpen] = useState(false);
  if (!allowed) return null;

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Modal
        open={open}
        onOpenChange={setOpen}
        trigger={
          <Button variant={variant} className="min-h-11" disabled={!online}>
            {t(labelKey)}
          </Button>
        }
        title={t(titleKey)}
        description={t(descKey)}
      >
        {open && children(() => setOpen(false))}
      </Modal>
      {!online && (
        <span className="text-body-sm text-text-secondary">{t("m62.action.offline")}</span>
      )}
    </div>
  );
}

type PointField = "learnerId" | "category" | "points";

function PointFields({
  award,
  onClose,
  onNotice,
}: {
  readonly award: AwardPointMutation;
  readonly onClose: () => void;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const [learnerId, setLearnerId] = useState("");
  const [kind, setKind] = useState<BehaviourKind>("positive");
  const [category, setCategory] = useState("");
  const [points, setPoints] = useState("1");
  const [note, setNote] = useState("");
  const [errors, setErrors] = useState<Partial<Record<PointField, MessageKey>>>({});
  const [submitError, setSubmitError] = useState<MessageKey | null>(null);
  const clear = (k: PointField) => setErrors((p) => ({ ...p, [k]: undefined }));

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields: Partial<Record<PointField, MessageKey>> = {};
    const magnitude = Number(points);
    if (!learnerId.trim()) fields.learnerId = "m62.point.learnerRequired";
    if (!category.trim()) fields.category = "m62.point.categoryRequired";
    if (!Number.isInteger(magnitude) || magnitude < 1 || magnitude > 50) {
      fields.points = "m62.point.pointsInvalid";
    }
    if (Object.keys(fields).length > 0) {
      setErrors(fields);
      return setSubmitError(null);
    }
    const parsed = BehaviourPointInputSchema.safeParse({
      learnerId: learnerId.trim(),
      kind,
      category: category.trim(),
      points: kind === "positive" ? magnitude : -magnitude,
      awardedAt: new Date().toISOString(),
      note: note.trim() || null,
      clientId: globalThis.crypto.randomUUID(),
      deviceId: null,
    });
    if (!parsed.success) return setSubmitError("m62.action.invalid");

    setErrors({});
    setSubmitError(null);
    try {
      const result = await award.mutateAsync(parsed.data);
      onClose();
      onNotice(result.queued ? "m62.offline.queued" : "m62.point.recorded");
    } catch (err) {
      const paths = m62FieldPaths(err);
      const srv: Partial<Record<PointField, MessageKey>> = {};
      if (paths.has("learnerId")) srv.learnerId = "m62.point.learnerRequired";
      if (paths.has("category")) srv.category = "m62.point.categoryRequired";
      if (paths.has("points")) srv.points = "m62.point.pointsInvalid";
      if (Object.keys(srv).length > 0) setErrors(srv);
      else setSubmitError(m62ErrorKey(err, { allowOffline: true }));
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
        <Select
          label={t("m62.point.kindLabel")}
          options={BehaviourKindSchema.options.map((v) => ({
            value: v,
            label: t(`m62.point.kind.${camel(v)}`),
          }))}
          value={kind}
          className="min-h-11"
          onChange={(e) => setKind(e.target.value as BehaviourKind)}
        />
        <Input
          type="number"
          min={1}
          max={50}
          step={1}
          label={t("m62.point.pointsLabel")}
          value={points}
          required
          className="min-h-11"
          onChange={(e) => {
            setPoints(e.target.value);
            clear("points");
          }}
          {...(errors.points ? { error: t(errors.points) } : {})}
        />
      </div>
      <Input
        label={t("m62.point.categoryLabel")}
        value={category}
        required
        maxLength={60}
        className="min-h-11"
        onChange={(e) => {
          setCategory(e.target.value);
          clear("category");
        }}
        {...(errors.category ? { error: t(errors.category) } : {})}
      />
      <Textarea
        label={t("m62.point.noteLabel")}
        value={note}
        maxLength={300}
        onChange={(e) => setNote(e.target.value)}
      />
      <M62FormFooter
        pending={award.isPending}
        submitKey="m62.point.awardAction"
        error={submitError}
        onClose={onClose}
      />
    </form>
  );
}

/**
 * L2 offline-capable modal to award behaviour points (`m62.behaviour.record`).
 * Append-only: no edit or delete. Never echoes learner name or note in notices (V-7).
 */
export function PointForm({
  awardPoint,
  onNotice,
}: {
  readonly awardPoint: AwardPointMutation;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const canRecord = useM62Permission("m62.behaviour.record");
  const canReadLearners = useM62Permission("m13.learner.read");
  useLearnersReady(canRecord && canReadLearners);
  const [open, setOpen] = useState(false);
  if (!canRecord) return null;

  return (
    <Modal
      open={open}
      onOpenChange={setOpen}
      trigger={
        <Button variant="primary" className="min-h-11">
          {t("m62.point.awardAction")}
        </Button>
      }
      title={t("m62.point.awardTitle")}
      description={t("m62.point.awardDescription")}
    >
      {open && (
        <PointFields award={awardPoint} onClose={() => setOpen(false)} onNotice={onNotice} />
      )}
    </Modal>
  );
}
