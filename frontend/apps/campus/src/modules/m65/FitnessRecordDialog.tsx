import { FitnessRecordInputSchema, FitnessUnitSchema, type FitnessUnit } from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useAddFitnessRecord } from "@nexus/services";
import { Button, Input, Modal, Select, Textarea } from "@nexus/ui-core";
import { useState, type FormEvent } from "react";
import { useOnline } from "../../app/RouteGuard";
import { useRuntime } from "../../app/TenantRuntime";
import { camel } from "../m38/SupportPlanList";
import { m65ErrorKey, serverFieldPaths, todayIsoDate, useM65Permission } from "./actionError";
import { DialogFooter, FormStatus, useLearnerOptions } from "./TeamsTab";

type FitnessField = "learnerId" | "testName" | "value" | "testedOn";

function FitnessRecordForm({
  onClose,
  onSuccess,
}: {
  readonly onClose: () => void;
  readonly onSuccess: () => void;
}) {
  const t = useText();
  const online = useOnline();
  const { timeZone } = useRuntime();
  const addFitness = useAddFitnessRecord();
  const learnerOptions = useLearnerOptions();
  const unitOptions = FitnessUnitSchema.options.map((value) => ({
    value,
    label: t(`m65.fitness.unit.${camel(value)}`),
  }));

  const [learnerId, setLearnerId] = useState("");
  const [testName, setTestName] = useState("");
  const [valueText, setValueText] = useState("");
  const [unit, setUnit] = useState<FitnessUnit>("seconds");
  const [testedOn, setTestedOn] = useState(() => todayIsoDate(timeZone));
  const [notes, setNotes] = useState("");
  const [errors, setErrors] = useState<Partial<Record<FitnessField, MessageKey>>>({});
  const [submitError, setSubmitError] = useState<MessageKey | null>(null);

  const effectiveLearnerId = learnerOptions.some((o) => o.value === learnerId)
    ? learnerId
    : (learnerOptions[0]?.value ?? "");
  const clear = (f: FitnessField) => (
    setErrors((p) => ({ ...p, [f]: undefined })),
    setSubmitError(null)
  );

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!online) return setSubmitError("m65.action.offline");
    const next: Partial<Record<FitnessField, MessageKey>> = {};
    if (!effectiveLearnerId) next.learnerId = "m65.fitness.error.learner";
    const trimmedTest = testName.trim();
    if (!trimmedTest || trimmedTest.length > 60) next.testName = "m65.fitness.error.testName";
    const trimmedVal = valueText.trim();
    const numVal = trimmedVal === "" ? Number.NaN : Number(trimmedVal);
    if (!Number.isFinite(numVal) || numVal < 0) next.value = "m65.fitness.error.value";
    const today = todayIsoDate(timeZone);
    if (!testedOn || testedOn > today) next.testedOn = "m65.fitness.error.testedOnFuture";
    if (Object.keys(next).length > 0) return (setErrors(next), setSubmitError(null));

    const parsed = FitnessRecordInputSchema.safeParse({
      learnerId: effectiveLearnerId,
      testName: trimmedTest,
      value: numVal,
      unit,
      testedOn,
      notes: notes.trim() || null,
    });
    if (!parsed.success) return setSubmitError("m65.action.invalid");
    setErrors({});
    setSubmitError(null);
    try {
      await addFitness.mutateAsync(parsed.data);
      onClose();
      onSuccess();
    } catch (err) {
      const paths = serverFieldPaths(err);
      const mapped: Partial<Record<FitnessField, MessageKey>> = {};
      if (paths.has("learnerId")) mapped.learnerId = "m65.fitness.error.learner";
      if (paths.has("testName")) mapped.testName = "m65.fitness.error.testName";
      if (paths.has("value")) mapped.value = "m65.fitness.error.value";
      if (paths.has("testedOn")) mapped.testedOn = "m65.fitness.error.testedOnFuture";
      if (Object.keys(mapped).length > 0) return (setErrors(mapped), setSubmitError(null));
      setSubmitError(m65ErrorKey(err));
    }
  }

  return (
    <form noValidate onSubmit={(e) => void handleSubmit(e)} className="space-y-3">
      <Select
        label={t("m65.fitness.field.learner")}
        options={learnerOptions}
        value={effectiveLearnerId}
        required
        className="min-h-11"
        onChange={(e) => (setLearnerId(e.target.value), clear("learnerId"))}
        {...(errors.learnerId ? { error: t(errors.learnerId) } : {})}
      />
      <Input
        label={t("m65.fitness.field.testName")}
        value={testName}
        required
        maxLength={60}
        className="min-h-11"
        onChange={(e) => (setTestName(e.target.value), clear("testName"))}
        {...(errors.testName ? { error: t(errors.testName) } : {})}
      />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Input
          type="number"
          min={0}
          step="any"
          label={t("m65.fitness.field.value")}
          value={valueText}
          required
          className="min-h-11"
          onChange={(e) => (setValueText(e.target.value), clear("value"))}
          {...(errors.value ? { error: t(errors.value) } : {})}
        />
        <Select
          label={t("m65.fitness.field.unit")}
          options={unitOptions}
          value={unit}
          className="min-h-11"
          onChange={(e) => (setUnit(e.target.value as FitnessUnit), setSubmitError(null))}
        />
      </div>
      <Input
        type="date"
        label={t("m65.fitness.field.testedOn")}
        value={testedOn}
        required
        className="min-h-11"
        onChange={(e) => (setTestedOn(e.target.value), clear("testedOn"))}
        {...(errors.testedOn ? { error: t(errors.testedOn) } : {})}
      />
      <Textarea
        label={t("m65.fitness.field.notes")}
        value={notes}
        maxLength={500}
        rows={3}
        onChange={(e) => (setNotes(e.target.value), setSubmitError(null))}
      />
      <FormStatus online={online} error={submitError} />
      <DialogFooter
        busy={addFitness.isPending}
        disabled={!online || learnerOptions.length === 0}
        cancelLabel={t("common.cancel")}
        submitLabel={addFitness.isPending ? t("m65.action.saving") : t("m65.fitness.save")}
        onCancel={onClose}
      />
    </form>
  );
}

/**
 * Online-only restricted fitness entry modal (`m65.fitness.record` only — deny by default).
 * A sports manager without `m65.fitness.record` sees no control.
 * Never echoes learner name/id, test name, fitness value or note in notices, titles, URLs or logs (V-7).
 */
export function FitnessRecordDialog({
  onNotice,
}: {
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const online = useOnline();
  const canRecordFitness = useM65Permission("m65.fitness.record");
  const [open, setOpen] = useState(false);

  if (!canRecordFitness) return null;

  return (
    <Modal
      open={open}
      onOpenChange={setOpen}
      trigger={
        <Button variant="primary" className="min-h-11" disabled={!online}>
          {t("m65.fitness.add.open")}
        </Button>
      }
      title={t("m65.fitness.add.title")}
      description={t("m65.fitness.add.description")}
    >
      {open && (
        <FitnessRecordForm
          onClose={() => setOpen(false)}
          onSuccess={() => onNotice("m65.fitness.added")}
        />
      )}
    </Modal>
  );
}
