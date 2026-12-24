import { zodResolver } from "@hookform/resolvers/zod";
import {
  ProgramInputSchema,
  ProgramKindSchema,
  type Institution,
  type Program,
  type ProgramInput,
  type YearLevel,
} from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useSaveProgram } from "@nexus/services";
import { Button, Checkbox, IconButton, Input, Modal, Select, useToast } from "@nexus/ui-core";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { Controller, useFieldArray, useForm } from "react-hook-form";
import { PROGRAM_KIND_KEY } from "./kinds";
import { FormAlert, FormFooter, fieldKey, institutionOptions, refusedPath } from "./structureForm";

const FORM = "m15-program-form";
const wholeNumber = (value: unknown) =>
  value === null || String(value).trim() === "" ? null : Number(value);

export interface ProgramDialogProps {
  /** `null` adds a program. */
  readonly program: Program | null;
  /** The program's year levels, in order. */
  readonly levels: readonly YearLevel[];
  readonly institutions: readonly Institution[];
  readonly online: boolean;
  readonly onClose: () => void;
}

/** Creates or changes a program with its year levels in one save (NEX-789). */
export function ProgramDialog({
  program,
  levels,
  institutions,
  online,
  onClose,
}: ProgramDialogProps) {
  const t = useText();
  const toast = useToast();
  const save = useSaveProgram();
  const [opened] = useState(() => levels.map((level) => level.id));
  const [alert, setAlert] = useState<MessageKey | null>(null);
  const { register, control, handleSubmit, watch, setError, formState } = useForm<ProgramInput>({
    resolver: zodResolver(ProgramInputSchema),
    defaultValues: {
      institutionId: program?.institutionId ?? institutions[0]?.id ?? "",
      code: program?.code ?? "",
      name: program?.name ?? "",
      kind: program?.kind ?? "school_stage",
      durationYears: program?.durationYears ?? null,
      active: program?.active ?? true,
      levels: levels.map(({ id, code, name }) => ({ id, code, name })),
      removedLevelIds: [],
    },
  });
  const rows = useFieldArray({ control, name: "levels", keyName: "fieldKey" });
  const { errors } = formState;

  const onSubmit = handleSubmit(async (input) => {
    setAlert(null);
    const kept = new Set(input.levels.map((level) => level.id));
    // Named one by one, so a level that somebody else just added is never removed with them.
    const removedLevelIds = opened.filter((id) => !kept.has(id));
    try {
      await save.mutateAsync({ id: program?.id ?? null, input: { ...input, removedLevelIds } });
      toast.show({ tone: "success", title: t("m15.write.saved") });
      onClose();
    } catch (error) {
      const refused = refusedPath(error);
      if (refused?.conflict && refused.path === "code") setError("code", { type: "taken" });
      else if (refused?.conflict && refused.path === "levels") setAlert("m15.level.inUse");
      else if (refused?.path === "removedLevelIds") setAlert("m15.level.changed");
      else setAlert("m15.write.saveFailed");
    }
  });

  return (
    <Modal
      open
      onOpenChange={(open) => !open && onClose()}
      size="lg"
      title={t(program ? "m15.write.editProgram" : "m15.write.addProgram")}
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
        {!program && institutions.length > 1 && (
          <Select
            label={t("m15.write.institution")}
            required
            options={institutionOptions(institutions)}
            {...register("institutionId")}
          />
        )}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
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
            options={ProgramKindSchema.options.map((value) => ({
              value,
              label: t(PROGRAM_KIND_KEY[value]),
            }))}
            {...register("kind")}
          />
          <Input
            type="number"
            numeric
            min={1}
            max={10}
            step={1}
            label={t("m15.write.duration")}
            description={t("m15.write.durationHint")}
            error={errors.durationYears && t("m15.write.durationInvalid")}
            {...register("durationYears", { setValueAs: wholeNumber })}
          />
        </div>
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

        <fieldset className="space-y-3">
          <legend className="text-body font-semibold text-text-primary">
            {t("m15.level.heading")}
          </legend>
          <p className="text-body-sm text-text-secondary">
            {t(rows.fields.length === 0 ? "m15.level.none" : "m15.level.hint")}
          </p>
          <ol className="space-y-3">
            {rows.fields.map((field, index) => {
              const problem = errors.levels?.[index];
              const place = { place: index + 1 };
              return (
                <li
                  key={field.fieldKey}
                  className="grid grid-cols-1 gap-2 rounded-md border border-border-default bg-bg-raised p-3 sm:grid-cols-[1fr_9rem_auto] sm:items-start"
                >
                  <Input
                    label={t("m15.addDialog.name")}
                    required
                    error={
                      problem?.name &&
                      t(fieldKey(watch(`levels.${index}.name`), "m15.addDialog.nameInvalid"))
                    }
                    {...register(`levels.${index}.name`)}
                  />
                  <Input
                    label={t("m15.addDialog.code")}
                    required
                    error={
                      problem?.code &&
                      t(
                        problem.code.type === "custom"
                          ? "m15.level.codeTwice"
                          : fieldKey(watch(`levels.${index}.code`), "m15.addDialog.codeInvalid"),
                      )
                    }
                    {...register(`levels.${index}.code`)}
                  />
                  <div className="flex gap-1 sm:pt-6">
                    <IconButton
                      type="button"
                      variant="ghost"
                      disabled={index === 0}
                      icon={<ArrowUp className="h-4 w-4" />}
                      aria-label={t("m15.level.moveUp", place)}
                      onClick={() => rows.move(index, index - 1)}
                    />
                    <IconButton
                      type="button"
                      variant="ghost"
                      disabled={index === rows.fields.length - 1}
                      icon={<ArrowDown className="h-4 w-4" />}
                      aria-label={t("m15.level.moveDown", place)}
                      onClick={() => rows.move(index, index + 1)}
                    />
                    <IconButton
                      type="button"
                      variant="ghost"
                      icon={<Trash2 className="h-4 w-4 text-danger-text" />}
                      aria-label={t("m15.level.remove", place)}
                      onClick={() => rows.remove(index)}
                    />
                  </div>
                </li>
              );
            })}
          </ol>
          {rows.fields.length < 30 && (
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={() => rows.append({ id: null, code: "", name: "" })}
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              {t("m15.level.add")}
            </Button>
          )}
        </fieldset>
      </form>
    </Modal>
  );
}
