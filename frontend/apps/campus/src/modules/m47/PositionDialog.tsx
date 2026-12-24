import { zodResolver } from "@hookform/resolvers/zod";
import {
  EmploymentTypeSchema,
  PositionInputSchema,
  type Position,
  type PositionInput,
} from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useSavePosition, useTenant } from "@nexus/services";
import { Input, Modal, Select } from "@nexus/ui-core";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { useOnline } from "../../app/RouteGuard";
import {
  FormAlert,
  FormFooter,
  fieldKey,
  institutionOptions,
  refusedPath,
} from "../m15/structureForm";
import { camel } from "../m38/SupportPlanList";
import { m47ErrorKey } from "./actionError";

const FORM = "m47-position-form";

export interface PositionDialogProps {
  /** `null` adds a position. */
  readonly position: Position | null;
  readonly onClose: () => void;
  readonly onSaved: () => void;
}

/** Creates or changes an approved position (NEX-790, L1). */
export function PositionDialog({ position, onClose, onSaved }: PositionDialogProps) {
  const t = useText();
  const online = useOnline();
  const tenant = useTenant();
  const save = useSavePosition();
  const [alert, setAlert] = useState<MessageKey | null>(null);
  const institutions = tenant.data?.institutions ?? [];
  const { register, handleSubmit, watch, setValue, setError, formState } = useForm<PositionInput>({
    resolver: zodResolver(PositionInputSchema),
    defaultValues: {
      institutionId: position?.institutionId ?? institutions[0]?.id ?? "",
      campusId: position?.campusId ?? null,
      code: position?.code ?? "",
      title: position?.title ?? "",
      department: position?.department ?? "",
      employmentType: position?.employmentType ?? "permanent",
      headcount: position?.headcount ?? 1,
    },
  });
  const { errors } = formState;
  const campuses = (tenant.data?.campuses ?? []).filter(
    (row) => row.institutionId === watch("institutionId"),
  );

  const onSubmit = handleSubmit(async (input) => {
    setAlert(null);
    try {
      await save.mutateAsync({ id: position?.id ?? null, input });
      onSaved();
      onClose();
    } catch (error) {
      const refused = refusedPath(error);
      if (refused?.conflict && (refused.path === "code" || refused.path === "headcount")) {
        setError(refused.path, { type: "taken" });
      } else setAlert(m47ErrorKey(error, "m47.position.isClosed"));
    }
  });

  return (
    <Modal
      open
      onOpenChange={(open) => !open && onClose()}
      title={t(position ? "m47.position.edit" : "m47.position.add")}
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
        <Input
          label={t("m47.position.title")}
          required
          error={errors.title && t(fieldKey(watch("title"), "m15.addDialog.nameInvalid"))}
          {...register("title")}
        />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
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
          <Input
            label={t("m47.position.department")}
            required
            error={
              errors.department &&
              t(fieldKey(watch("department"), "m47.position.departmentInvalid"))
            }
            {...register("department")}
          />
          {!position && institutions.length > 1 && (
            <Select
              label={t("m15.write.institution")}
              required
              options={institutionOptions(institutions)}
              {...register("institutionId", { onChange: () => setValue("campusId", null) })}
            />
          )}
          <Select
            label={t("m47.record.campus")}
            options={[
              { value: "", label: t("m47.record.allCampuses") },
              ...campuses.map((row) => ({ value: row.id, label: row.name })),
            ]}
            value={watch("campusId") ?? ""}
            onChange={(e) => setValue("campusId", e.target.value || null)}
          />
          <Select
            label={t("m47.record.type")}
            required
            options={EmploymentTypeSchema.options.map((value) => ({
              value,
              label: t(`m47.employmentType.${camel(value)}`),
            }))}
            {...register("employmentType")}
          />
          <Input
            type="number"
            numeric
            min={1}
            max={500}
            step={1}
            label={t("m47.position.headcount")}
            required
            error={
              errors.headcount &&
              t(
                errors.headcount.type === "taken"
                  ? "m47.position.headcountTooLow"
                  : "m47.position.headcountInvalid",
              )
            }
            {...register("headcount", { valueAsNumber: true })}
          />
        </div>
      </form>
    </Modal>
  );
}
