import {
  AdministrationOutcomeSchema,
  MedicationAdministrationInputSchema,
  type AdministrationOutcome,
  type MedicationOrder,
} from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import type { useRecordDose } from "@nexus/services";
import { Button, Input, Modal, Select, Textarea } from "@nexus/ui-core";
import { useState, type FormEvent, type ReactNode } from "react";
import { useOnline } from "../../app/RouteGuard";
import { useRuntime } from "../../app/TenantRuntime";
import { camel } from "../m38/SupportPlanList";
import {
  localDateInZone,
  localInputNow,
  localInputToUtcIso,
  m61ErrorKey,
  m61FieldPaths,
  useM61AnyPermission,
  useM61Permission,
} from "./actionError";

/** Shared M61 form submit / cancel footer and inline alert (no health text, V-7). */
export function M61FormFooter({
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
          {pending ? t("m61.action.saving") : t(submitKey)}
        </Button>
      </div>
    </>
  );
}

/** Shared online-only modal trigger for `m61.health.record` care actions (disables offline). */
export function OnlineCareModal({
  labelKey,
  titleKey,
  descKey,
  variant = "primary",
  children,
}: {
  readonly labelKey: MessageKey;
  readonly titleKey: MessageKey;
  readonly descKey: MessageKey;
  readonly variant?: "primary" | "secondary";
  readonly children: (close: () => void) => ReactNode;
}) {
  const t = useText();
  const canRecord = useM61Permission("m61.health.record");
  const online = useOnline();
  const [open, setOpen] = useState(false);
  if (!canRecord) return null;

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
        <span className="text-body-sm text-text-secondary">{t("m61.action.offline")}</span>
      )}
    </div>
  );
}

export type RecordDoseMutation = ReturnType<typeof useRecordDose>;

function DoseFields({
  order,
  recordDose,
  onClose,
  onNotice,
}: {
  readonly order: MedicationOrder;
  readonly recordDose: RecordDoseMutation;
  readonly onClose: () => void;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const { timeZone } = useRuntime();
  const [givenAt, setGivenAt] = useState(localInputNow);
  const [outcome, setOutcome] = useState<AdministrationOutcome>("given");
  const [note, setNote] = useState("");
  const [givenAtError, setGivenAtError] = useState<MessageKey | null>(null);
  const [submitError, setSubmitError] = useState<MessageKey | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const givenIso = localInputToUtcIso(givenAt);
    if (!givenIso) {
      setGivenAtError("m61.dose.givenAtInvalid");
      return setSubmitError(null);
    }
    const givenOn = localDateInZone(timeZone, new Date(givenIso));
    if (givenOn < order.startsOn || (order.endsOn !== null && givenOn > order.endsOn)) {
      setGivenAtError("m61.dose.givenAtInvalid");
      return setSubmitError(null);
    }
    const parsed = MedicationAdministrationInputSchema.safeParse({
      orderId: order.id,
      givenAt: givenIso,
      outcome,
      note: note.trim() || null,
      clientId: globalThis.crypto.randomUUID(),
      deviceId: null,
    });
    if (!parsed.success) return setSubmitError("m61.action.invalid");
    setGivenAtError(null);
    setSubmitError(null);
    try {
      const result = await recordDose.mutateAsync(parsed.data);
      onClose();
      onNotice(result.queued ? "m61.offline.queued" : "m61.dose.recorded");
    } catch (err) {
      if (m61FieldPaths(err).has("givenAt")) {
        setGivenAtError("m61.dose.givenAtInvalid");
      } else {
        setSubmitError(m61ErrorKey(err, { allowOffline: true }));
      }
    }
  }

  return (
    <form noValidate onSubmit={(e) => void handleSubmit(e)} className="space-y-3">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Input label={t("m61.dose.doseLabel")} value={order.dose} readOnly className="min-h-11" />
        <Input
          label={t("m61.dose.routeLabel")}
          value={t(`m61.medication.route.${camel(order.route)}`)}
          readOnly
          className="min-h-11"
        />
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Input
          type="datetime-local"
          label={t("m61.dose.givenAtLabel")}
          value={givenAt}
          required
          className="min-h-11"
          onChange={(e) => {
            setGivenAt(e.target.value);
            setGivenAtError(null);
          }}
          {...(givenAtError ? { error: t(givenAtError) } : {})}
        />
        <Select
          label={t("m61.dose.statusLabel")}
          options={AdministrationOutcomeSchema.options.map((v) => ({
            value: v,
            label: t(`m61.medication.outcome.${camel(v)}`),
          }))}
          value={outcome}
          className="min-h-11"
          onChange={(e) => setOutcome(e.target.value as AdministrationOutcome)}
        />
      </div>
      <Textarea
        label={t("m61.dose.noteLabel")}
        value={note}
        maxLength={300}
        onChange={(e) => setNote(e.target.value)}
      />
      <M61FormFooter
        pending={recordDose.isPending}
        submitKey="m61.dose.recordAction"
        error={submitError}
        onClose={onClose}
      />
    </form>
  );
}

/**
 * L2 offline-capable modal to record a medication dose on an active order
 * (`m61.medication.administer` or `m61.health.record`). Append-only: no edit or delete.
 */
export function DoseForm({
  order,
  recordDose,
  onNotice,
}: {
  readonly order: MedicationOrder;
  readonly recordDose: RecordDoseMutation;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const { timeZone } = useRuntime();
  const canRecord = useM61AnyPermission(["m61.medication.administer", "m61.health.record"]);
  const [open, setOpen] = useState(false);

  const today = localDateInZone(timeZone);
  if (!canRecord || (order.endsOn !== null && order.endsOn < today)) return null;

  return (
    <Modal
      open={open}
      onOpenChange={setOpen}
      trigger={
        <Button variant="primary" className="min-h-11">
          {t("m61.dose.recordAction")}
        </Button>
      }
      title={t("m61.dose.title")}
      description={t("m61.dose.description")}
    >
      {open && (
        <DoseFields
          order={order}
          recordDose={recordDose}
          onClose={() => setOpen(false)}
          onNotice={onNotice}
        />
      )}
    </Modal>
  );
}
