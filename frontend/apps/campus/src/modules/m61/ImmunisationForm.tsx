import { ImmunisationSourceSchema, type ImmunisationSource } from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useAddImmunisation } from "@nexus/services";
import { Input, Select } from "@nexus/ui-core";
import { useState, type FormEvent } from "react";
import { useRuntime } from "../../app/TenantRuntime";
import { camel } from "../m38/SupportPlanList";
import { m61ErrorKey, m61FieldPaths, useLearnerPickerData } from "./actionError";
import { M61FormFooter, OnlineCareModal } from "./FormParts";
import { localDateInZone, validateImmunisation } from "./validation";

type Notice = (key: MessageKey) => void;

function ImmunisationFields({
  onClose,
  onNotice,
}: {
  readonly onClose: () => void;
  readonly onNotice: Notice;
}) {
  const t = useText();
  const { timeZone } = useRuntime();
  const { byId: learners } = useLearnerPickerData();
  const add = useAddImmunisation();
  const today = localDateInZone(timeZone);
  const [f, setF] = useState({
    learnerId: "",
    vaccine: "",
    doseNumber: "1",
    givenOn: today,
    source: "clinic" as ImmunisationSource,
  });
  const [errors, setErrors] = useState<
    Partial<Record<"learnerId" | "vaccine" | "doseNumber" | "givenOn", MessageKey>>
  >({});
  const [submitError, setSubmitError] = useState<MessageKey | null>(null);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const res = validateImmunisation(today, f);
    if (!res.ok) {
      setErrors(res.fields);
      return setSubmitError(res.form ?? null);
    }
    setErrors({});
    setSubmitError(null);
    try {
      await add.mutateAsync(res.data);
      onClose();
      onNotice("m61.immunisation.added");
    } catch (err) {
      if (m61FieldPaths(err).has("givenOn"))
        setErrors({ givenOn: "m61.immunisation.givenOnInvalid" });
      else setSubmitError(m61ErrorKey(err));
    }
  }

  return (
    <form noValidate onSubmit={(e) => void onSubmit(e)} className="space-y-3">
      <Select
        label={t("m61.allergy.learner")}
        placeholder={t("m61.allergy.learnerPlaceholder")}
        options={learners}
        value={f.learnerId}
        required
        className="min-h-11"
        onChange={(e) => {
          setF((p) => ({ ...p, learnerId: e.target.value }));
          setErrors((p) => ({ ...p, learnerId: undefined }));
        }}
        {...(errors.learnerId ? { error: t(errors.learnerId) } : {})}
      />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Input
          label={t("m61.immunisation.vaccineLabel")}
          value={f.vaccine}
          required
          maxLength={80}
          className="min-h-11"
          onChange={(e) => {
            setF((p) => ({ ...p, vaccine: e.target.value }));
            setErrors((p) => ({ ...p, vaccine: undefined }));
          }}
          {...(errors.vaccine ? { error: t(errors.vaccine) } : {})}
        />
        <Input
          type="number"
          min={1}
          max={10}
          label={t("m61.immunisation.doseNumberLabel")}
          value={f.doseNumber}
          required
          className="min-h-11"
          onChange={(e) => {
            setF((p) => ({ ...p, doseNumber: e.target.value }));
            setErrors((p) => ({ ...p, doseNumber: undefined }));
          }}
          {...(errors.doseNumber ? { error: t(errors.doseNumber) } : {})}
        />
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Input
          type="date"
          label={t("m61.immunisation.givenOnLabel")}
          value={f.givenOn}
          required
          className="min-h-11"
          onChange={(e) => {
            setF((p) => ({ ...p, givenOn: e.target.value }));
            setErrors((p) => ({ ...p, givenOn: undefined }));
          }}
          {...(errors.givenOn ? { error: t(errors.givenOn) } : {})}
        />
        <Select
          label={t("m61.immunisation.sourceLabel")}
          options={ImmunisationSourceSchema.options.map((v) => ({
            value: v,
            label: t(`m61.immunisation.source.${camel(v)}`),
          }))}
          value={f.source}
          className="min-h-11"
          onChange={(e) => setF((p) => ({ ...p, source: e.target.value as ImmunisationSource }))}
        />
      </div>
      <M61FormFooter
        pending={add.isPending}
        submitKey="m61.immunisation.addAction"
        error={submitError}
        onClose={onClose}
      />
    </form>
  );
}

/** Online-only modal to add an immunisation record (`m61.health.record`). */
export function ImmunisationFormModal({ onNotice }: { readonly onNotice: Notice }) {
  return (
    <OnlineCareModal
      labelKey="m61.immunisation.addAction"
      titleKey="m61.immunisation.addTitle"
      descKey="m61.immunisation.description"
    >
      {(close) => <ImmunisationFields onClose={close} onNotice={onNotice} />}
    </OnlineCareModal>
  );
}
