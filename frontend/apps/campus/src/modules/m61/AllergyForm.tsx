import {
  AllergenTagSchema,
  AllergyInputSchema,
  AllergySeveritySchema,
  AllergyUpdateInputSchema,
  type AllergenTag,
  type Allergy,
  type AllergyInput,
  type AllergySeverity,
  type AllergyUpdateInput,
} from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useAddAllergy, useUpdateAllergy } from "@nexus/services";
import { Checkbox, Input, Select, Textarea } from "@nexus/ui-core";
import { useState, type FormEvent } from "react";
import { camel } from "../m38/SupportPlanList";
import { m61ErrorKey, m61FieldPaths, useLearnerPickerData } from "./actionError";
import { M61FormFooter, OnlineCareModal } from "./FormParts";
import { HealthFileField } from "./HealthFileField";
import type { ValidationResult } from "./validation";

type Notice = (key: MessageKey) => void;
type AllergyFieldError = "learnerId" | "allergen" | "emergencyPlanFileId";

function validateAllergyForm(
  isEdit: boolean,
  v: {
    learnerId: string;
    allergen: string;
    severity: AllergySeverity;
    tags: readonly AllergenTag[];
    reaction: string;
    emergencyPlanFileId: string | null;
  },
): ValidationResult<AllergyInput | AllergyUpdateInput, AllergyFieldError> {
  const fields: Partial<Record<AllergyFieldError, MessageKey>> = {};
  if (!isEdit && !v.learnerId) fields.learnerId = "m61.allergy.learnerRequired";
  if (!v.allergen.trim()) fields.allergen = "m61.allergy.allergenRequired";
  if (v.severity === "anaphylaxis" && v.emergencyPlanFileId === null) {
    fields.emergencyPlanFileId = "m61.allergy.anaphylaxisPlanNote";
  }
  if (Object.keys(fields).length > 0) return { ok: false, fields };
  const base = {
    allergen: v.allergen.trim(),
    allergenTags: [...v.tags],
    severity: v.severity,
    reaction: v.reaction.trim() || null,
    emergencyPlanFileId: v.emergencyPlanFileId,
  };
  const parsed = isEdit
    ? AllergyUpdateInputSchema.safeParse(base)
    : AllergyInputSchema.safeParse({ ...base, learnerId: v.learnerId });
  return parsed.success
    ? { ok: true, data: parsed.data }
    : { ok: false, fields: {}, form: "m61.action.invalid" };
}

function AllergyFields({
  allergy,
  onClose,
  onNotice,
}: {
  readonly allergy?: Allergy;
  readonly onClose: () => void;
  readonly onNotice: Notice;
}) {
  const t = useText();
  const { byId: learners } = useLearnerPickerData();
  const add = useAddAllergy();
  const update = useUpdateAllergy();
  const [f, setF] = useState({
    learnerId: allergy?.learnerId ?? "",
    allergen: allergy?.allergen ?? "",
    severity: (allergy?.severity ?? "mild") as AllergySeverity,
    tags: (allergy?.allergenTags ?? []) as readonly AllergenTag[],
    reaction: allergy?.reaction ?? "",
    emergencyPlanFileId: allergy?.emergencyPlanFileId ?? null,
  });
  const [errors, setErrors] = useState<Partial<Record<AllergyFieldError, MessageKey>>>({});
  const [submitError, setSubmitError] = useState<MessageKey | null>(null);
  const isEdit = allergy !== undefined;

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const res = validateAllergyForm(isEdit, f);
    if (!res.ok) {
      setErrors(res.fields);
      return setSubmitError(res.form ?? null);
    }
    setErrors({});
    setSubmitError(null);
    try {
      if (isEdit) {
        await update.mutateAsync({ allergyId: allergy.id, input: res.data as AllergyUpdateInput });
        onClose();
        onNotice("m61.allergy.updated");
      } else {
        await add.mutateAsync(res.data as AllergyInput);
        onClose();
        onNotice("m61.allergy.added");
      }
    } catch (err) {
      const paths = m61FieldPaths(err);
      if (paths.has("learnerId")) setErrors({ learnerId: "m61.allergy.learnerRequired" });
      else if (paths.has("allergen")) setErrors({ allergen: "m61.allergy.allergenRequired" });
      else if (paths.has("emergencyPlanFileId")) {
        setErrors({
          emergencyPlanFileId:
            f.severity === "anaphylaxis" && f.emergencyPlanFileId === null
              ? "m61.allergy.anaphylaxisPlanNote"
              : "m61.file.checkFailed",
        });
      } else setSubmitError(m61ErrorKey(err));
    }
  }

  return (
    <form noValidate onSubmit={(e) => void onSubmit(e)} className="space-y-3">
      {!isEdit && (
        <Select
          label={t("m61.allergy.learner")}
          placeholder={t("m61.allergy.learnerPlaceholder")}
          options={learners}
          value={f.learnerId}
          required
          className="min-h-11"
          onChange={(e) => {
            setF((p) => ({ ...p, learnerId: e.target.value, emergencyPlanFileId: null }));
            setErrors((p) => ({ ...p, learnerId: undefined, emergencyPlanFileId: undefined }));
          }}
          {...(errors.learnerId ? { error: t(errors.learnerId) } : {})}
        />
      )}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Input
          label={t("m61.allergy.allergenLabel")}
          value={f.allergen}
          required
          maxLength={80}
          className="min-h-11"
          onChange={(e) => {
            setF((p) => ({ ...p, allergen: e.target.value }));
            setErrors((p) => ({ ...p, allergen: undefined }));
          }}
          {...(errors.allergen ? { error: t(errors.allergen) } : {})}
        />
        <Select
          label={t("m61.allergy.severityLabel")}
          options={AllergySeveritySchema.options.map((v) => ({
            value: v,
            label: t(`m61.allergy.severity.${camel(v)}`),
          }))}
          value={f.severity}
          className="min-h-11"
          onChange={(e) => {
            setF((p) => ({ ...p, severity: e.target.value as AllergySeverity }));
            setErrors((p) => ({ ...p, emergencyPlanFileId: undefined }));
          }}
        />
      </div>
      <HealthFileField
        learnerId={f.learnerId}
        purpose="allergy_plan"
        fileId={f.emergencyPlanFileId}
        required={f.severity === "anaphylaxis"}
        error={errors.emergencyPlanFileId}
        onChange={(fileId) => {
          setF((p) => ({ ...p, emergencyPlanFileId: fileId }));
          setErrors((p) => ({ ...p, emergencyPlanFileId: undefined }));
        }}
      />
      <fieldset className="space-y-2">
        <legend className="text-body-sm font-medium text-text-primary">
          {t("m61.allergy.tagsLabel")}
        </legend>
        <div className="grid grid-cols-2 gap-1 sm:grid-cols-3">
          {AllergenTagSchema.options.map((tag) => (
            <Checkbox
              key={tag}
              label={t(`m61.allergy.tag.${camel(tag)}`)}
              checked={f.tags.includes(tag)}
              onCheckedChange={(c) =>
                setF((p) => ({
                  ...p,
                  tags: c ? [...p.tags, tag] : p.tags.filter((x) => x !== tag),
                }))
              }
            />
          ))}
        </div>
      </fieldset>
      <Textarea
        label={t("m61.allergy.reactionLabel")}
        value={f.reaction}
        maxLength={300}
        onChange={(e) => setF((p) => ({ ...p, reaction: e.target.value }))}
      />
      <M61FormFooter
        pending={add.isPending || update.isPending}
        submitKey={isEdit ? "common.save" : "m61.allergy.addAction"}
        error={submitError}
        onClose={onClose}
      />
    </form>
  );
}

/** Online-only modal to add or edit a learner allergy (`m61.health.record`). */
export function AllergyFormModal({
  allergy,
  onNotice,
}: {
  readonly allergy?: Allergy;
  readonly onNotice: Notice;
}) {
  const isEdit = allergy !== undefined;
  return (
    <OnlineCareModal
      labelKey={isEdit ? "m61.allergy.editAction" : "m61.allergy.addAction"}
      titleKey={isEdit ? "m61.allergy.editTitle" : "m61.allergy.addTitle"}
      descKey="m61.allergy.description"
      variant={isEdit ? "secondary" : "primary"}
    >
      {(close) => (
        <AllergyFields {...(allergy ? { allergy } : {})} onClose={close} onNotice={onNotice} />
      )}
    </OnlineCareModal>
  );
}
