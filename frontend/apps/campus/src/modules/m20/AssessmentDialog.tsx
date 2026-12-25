import {
  AssessmentInputSchema,
  AssessmentKindSchema,
  type Assessment,
  type Rubric,
} from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useSaveAssessment } from "@nexus/services";
import { Input, Modal, Select, useToast } from "@nexus/ui-core";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { FormAlert, FormFooter, fieldKey, refusedPath } from "../m15/structureForm";
import { focusFirstProblem, problemsOf } from "../m18/feeForm";
import { KIND_LABELS } from "./labels";

const FORM = "m20-assessment-form";
const REFUSED: Readonly<Record<string, MessageKey>> = {
  name: "m20.setup.nameTaken",
  maxMarks: "m20.setup.maxBelowMark",
  rubricId: "m20.setup.rubricFixed",
  weightPercent: "m20.setup.weightFixed",
  status: "m20.markSheet.closedError",
};
const number = (text: string) => (text.trim() === "" ? Number.NaN : Number(text));

export interface SubjectChoice {
  readonly id: string;
  readonly name: string;
}

export interface AssessmentDialogProps {
  /** `null` adds a draft. */
  readonly assessment: Assessment | null;
  readonly subjects: readonly SubjectChoice[];
  readonly rubrics: readonly Rubric[];
  readonly online: boolean;
  readonly onClose: () => void;
  readonly onSaved: (row: Assessment) => void;
}

/** Adds or changes an assessment (NEX-810). */
export function AssessmentDialog(props: AssessmentDialogProps) {
  const { assessment, subjects, rubrics, online, onClose, onSaved } = props;
  const t = useText();
  const toast = useToast();
  const save = useSaveAssessment();
  const [tried, setTried] = useState(false);
  const [alert, setAlert] = useState<MessageKey | null>(null);
  const { register, handleSubmit, watch } = useForm({
    defaultValues: {
      subjectOfferingId: assessment?.subjectOfferingId ?? subjects[0]?.id ?? "",
      name: assessment?.name ?? "",
      kind: assessment?.kind ?? "test",
      maxMarks: String(assessment?.maxMarks ?? ""),
      weightPercent: String(assessment?.weightPercent ?? ""),
      rubricId: assessment?.rubricId ?? "",
      dueOn: assessment?.dueOn ?? "",
    },
  });
  const draft = watch();
  const input = {
    ...draft,
    maxMarks: number(draft.maxMarks),
    weightPercent: number(draft.weightPercent),
    rubricId: draft.rubricId || null,
    dueOn: draft.dueOn || null,
  };
  const problems = tried ? problemsOf(AssessmentInputSchema, input) : new Set<string>();

  const onSubmit = handleSubmit(async () => {
    setTried(true);
    setAlert(null);
    const parsed = AssessmentInputSchema.safeParse(input);
    if (!parsed.success) return focusFirstProblem(FORM);
    try {
      const row = await save.mutateAsync({ id: assessment?.id ?? null, input: parsed.data });
      toast.show({ tone: "success", title: t("m15.write.saved") });
      onSaved(row);
    } catch (error) {
      setAlert(REFUSED[refusedPath(error)?.path ?? ""] ?? "m15.write.saveFailed");
    }
  });

  return (
    <Modal
      open
      onOpenChange={(open) => !open && onClose()}
      title={t(assessment ? "m20.setup.edit" : "m20.setup.add")}
      footer={
        <FormFooter
          form={FORM}
          online={online}
          busy={save.isPending}
          submitLabel={t("common.save")}
          onClose={onClose}
        />
      }
    >
      <form id={FORM} onSubmit={(e) => void onSubmit(e)} noValidate className="space-y-4">
        <FormAlert messageKey={alert} />
        {!assessment && (
          <p className="text-body-sm text-text-secondary">{t("m20.setup.draftNote")}</p>
        )}
        {!assessment && (
          <Select
            label={t("m20.setup.subject")}
            required
            options={subjects.map((row) => ({ value: row.id, label: row.name }))}
            {...register("subjectOfferingId")}
          />
        )}
        <Input
          label={t("m15.addDialog.name")}
          required
          maxLength={200}
          error={problems.has("name") ? t("common.required") : undefined}
          {...register("name")}
        />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Select
            label={t("m20.setup.kind")}
            required
            options={AssessmentKindSchema.options.map((kind) => ({
              value: kind,
              label: t(KIND_LABELS[kind]),
            }))}
            {...register("kind")}
          />
          <Input type="date" label={t("m20.setup.dueOn")} {...register("dueOn")} />
          <Input
            numeric
            inputMode="decimal"
            label={t("m20.setup.maxMarks")}
            required
            error={
              problems.has("maxMarks")
                ? t(fieldKey(draft.maxMarks, "m20.setup.maxInvalid"))
                : undefined
            }
            {...register("maxMarks")}
          />
          <Input
            numeric
            inputMode="decimal"
            label={t("m20.setup.weight")}
            description={t("m20.setup.weightHint")}
            required
            error={
              problems.has("weightPercent")
                ? t(fieldKey(draft.weightPercent, "m20.setup.percentInvalid"))
                : undefined
            }
            {...register("weightPercent")}
          />
        </div>
        <Select
          label={t("m20.setup.rubric")}
          options={[
            { value: "", label: t("m20.setup.noRubric") },
            ...rubrics.map((row) => ({ value: row.id, label: row.name })),
          ]}
          {...register("rubricId")}
        />
      </form>
    </Modal>
  );
}
