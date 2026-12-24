import { zodResolver } from "@hookform/resolvers/zod";
import {
  SubjectInputSchema,
  SubjectKindSchema,
  type Institution,
  type Subject,
  type SubjectInput,
} from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import { useSaveSubject } from "@nexus/services";
import { Checkbox, Input, Modal, Select, useToast } from "@nexus/ui-core";
import { useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { SUBJECT_KIND_KEY } from "./kinds";
import { FormAlert, FormFooter, fieldKey, institutionOptions, refusedPath } from "./structureForm";

const FORM = "m15-subject-form";

export interface SubjectDialogProps {
  /** `null` adds a subject. */
  readonly subject: Subject | null;
  readonly institutions: readonly Institution[];
  readonly online: boolean;
  readonly onClose: () => void;
}

/** Creates or changes a subject (NEX-789). */
export function SubjectDialog({ subject, institutions, online, onClose }: SubjectDialogProps) {
  const t = useText();
  const toast = useToast();
  const save = useSaveSubject();
  const [failed, setFailed] = useState(false);
  const { register, control, handleSubmit, watch, setError, formState } = useForm<SubjectInput>({
    resolver: zodResolver(SubjectInputSchema),
    defaultValues: {
      institutionId: subject?.institutionId ?? institutions[0]?.id ?? "",
      code: subject?.code ?? "",
      name: subject?.name ?? "",
      kind: subject?.kind ?? "core",
      credits: subject?.credits ?? null,
      active: subject?.active ?? true,
    },
  });
  const { errors } = formState;

  const onSubmit = handleSubmit(async (input) => {
    setFailed(false);
    try {
      await save.mutateAsync({ id: subject?.id ?? null, input });
      toast.show({ tone: "success", title: t("m15.write.saved") });
      onClose();
    } catch (error) {
      const refused = refusedPath(error);
      if (refused?.conflict && refused.path === "code") setError("code", { type: "taken" });
      else setFailed(true);
    }
  });

  return (
    <Modal
      open
      onOpenChange={(open) => !open && onClose()}
      title={t(subject ? "m15.write.editSubject" : "m15.write.addSubject")}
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
        <FormAlert messageKey={failed ? "m15.write.saveFailed" : null} />
        {!subject && institutions.length > 1 && (
          <Select
            label={t("m15.write.institution")}
            required
            options={institutionOptions(institutions)}
            {...register("institutionId")}
          />
        )}
        <Input
          label={t("m15.addDialog.name")}
          required
          error={errors.name && t(fieldKey(watch("name"), "m15.addDialog.nameInvalid"))}
          {...register("name")}
        />
        <Input
          label={t("m15.addDialog.code")}
          description={t("m15.addDialog.codeHint")}
          required
          error={
            errors.code &&
            t(
              errors.code.type === "taken"
                ? "m15.write.codeTaken"
                : fieldKey(watch("code"), "m15.addDialog.codeInvalid"),
            )
          }
          {...register("code")}
        />
        <Select
          label={t("m15.addDialog.kind")}
          required
          options={SubjectKindSchema.options.map((value) => ({
            value,
            label: t(SUBJECT_KIND_KEY[value]),
          }))}
          {...register("kind")}
        />
        <Input
          type="number"
          numeric
          min={0}
          max={60}
          step={0.5}
          label={t("m15.write.credits")}
          description={t("m15.write.creditsHint")}
          error={errors.credits && t("m15.write.creditsInvalid")}
          {...register("credits", {
            setValueAs: (value: unknown) =>
              value === null || String(value).trim() === "" ? null : Number(value),
          })}
        />
        <Controller
          control={control}
          name="active"
          render={({ field }) => (
            <Checkbox
              label={t("m15.write.active")}
              description={t("m15.write.activeHint")}
              checked={field.value}
              onCheckedChange={(checked) => field.onChange(checked === true)}
            />
          )}
        />
      </form>
    </Modal>
  );
}
