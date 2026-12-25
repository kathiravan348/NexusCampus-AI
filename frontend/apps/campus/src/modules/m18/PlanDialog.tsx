import { FeePlanInputSchema, type FeeHead, type FeePlan, type Institution } from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useCalendars, usePrograms, useSaveFeePlan, useYearLevels } from "@nexus/services";
import { Input, Modal, Select, useToast } from "@nexus/ui-core";
import { useState } from "react";
import { useForm } from "react-hook-form";
import {
  FormAlert,
  FormFooter,
  fieldKey,
  institutionOptions,
  refusedPath,
} from "../m15/structureForm";
import { focusFirstProblem, problemsOf } from "./feeForm";
import { PlanInstalments } from "./PlanInstalments";
import { PlanLines } from "./PlanLines";
import { planDraft, planInput } from "./planForm";

const FORM = "m18-plan-form";

export interface PlanDialogProps {
  /** `null` adds a fee plan. */
  readonly plan: FeePlan | null;
  readonly heads: readonly FeeHead[];
  readonly institutions: readonly Institution[];
  readonly online: boolean;
  readonly onClose: () => void;
}

/** Adds or changes a fee plan with its lines and instalments in one save (NEX-806). */
export function PlanDialog({ plan, heads, institutions, online, onClose }: PlanDialogProps) {
  const t = useText();
  const toast = useToast();
  const save = useSaveFeePlan();
  const form = useForm({ defaultValues: planDraft(plan, institutions[0]) });
  const [tried, setTried] = useState(false);
  const [alert, setAlert] = useState<MessageKey | null>(null);
  const draft = form.watch();
  const years = useCalendars(draft.institutionId || null);
  const programs = usePrograms();
  const levels = useYearLevels();
  const problems = tried ? problemsOf(FeePlanInputSchema, planInput(draft)) : new Set<string>();

  const inPlace = <T extends { readonly institutionId: string }>(rows: readonly T[] | undefined) =>
    (rows ?? []).filter((row) => row.institutionId === draft.institutionId);
  const already = new Set(plan?.lines.map((line) => line.feeHeadId));
  const usable = inPlace(heads).filter((head) => head.active || already.has(head.id));
  const levelRows = (levels.data?.items ?? []).filter((row) => row.programId === draft.programId);

  const onSubmit = form.handleSubmit(async (values) => {
    setTried(true);
    setAlert(null);
    const parsed = FeePlanInputSchema.safeParse(planInput(values));
    if (!parsed.success) return focusFirstProblem(FORM);
    try {
      await save.mutateAsync({ id: plan?.id ?? null, input: parsed.data });
      toast.show({ tone: "success", title: t("m15.write.saved") });
      onClose();
    } catch (error) {
      const refused = refusedPath(error);
      if (refused?.conflict && refused.path === "currency") setAlert("m18.setup.currencyUsed");
      else if (refused?.conflict && refused.path === "lines") setAlert("m18.setup.totalUsed");
      else if (refused?.conflict && refused.path === "instalments")
        setAlert("m18.setup.instalmentUsed");
      else setAlert("m15.write.saveFailed");
    }
  });

  return (
    <Modal
      open
      onOpenChange={(open) => !open && onClose()}
      size="lg"
      title={t(plan ? "m18.setup.editPlan" : "m18.setup.addPlan")}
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
        {plan && <p className="text-body-sm text-text-secondary">{t("m18.setup.planNote")}</p>}
        {!plan && institutions.length > 1 && (
          <Select
            label={t("m15.write.institution")}
            required
            options={institutionOptions(institutions)}
            value={draft.institutionId}
            onChange={(event) => {
              // Years, programs and heads belong to one institution, so the choices start again.
              const chosen = institutions.find((row) => row.id === event.target.value);
              form.reset({ ...planDraft(null, chosen), name: draft.name });
            }}
          />
        )}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Input
            label={t("m15.addDialog.name")}
            required
            error={
              problems.has("name")
                ? t(fieldKey(draft.name, "m15.addDialog.nameInvalid"))
                : undefined
            }
            {...form.register("name")}
          />
          <Input
            label={t("m18.setup.currency")}
            description={t("m18.setup.currencyHint")}
            required
            maxLength={3}
            error={
              problems.has("currency")
                ? t(fieldKey(draft.currency, "m18.setup.currencyInvalid"))
                : undefined
            }
            {...form.register("currency")}
          />
          <Select
            label={t("m15.addDialog.academicYear")}
            required
            options={[
              { value: "", label: t("m18.setup.chooseYear") },
              ...(years.data?.items ?? []).map((row) => ({
                value: row.id,
                label: row.academicYear,
              })),
            ]}
            error={problems.has("academicYearId") ? t("common.required") : undefined}
            {...form.register("academicYearId")}
            value={draft.academicYearId}
          />
          <Select
            label={t("m15.addDialog.program")}
            options={[
              { value: "", label: t("m18.setup.allPrograms") },
              ...inPlace(programs.data?.items).map((row) => ({ value: row.id, label: row.name })),
            ]}
            {...form.register("programId", { onChange: () => form.setValue("yearLevelId", "") })}
            value={draft.programId}
          />
          {draft.programId !== "" && (
            <Select
              label={t("m15.addDialog.yearLevel")}
              options={[
                { value: "", label: t("m18.setup.allLevels") },
                ...levelRows.map((row) => ({ value: row.id, label: row.name })),
              ]}
              {...form.register("yearLevelId")}
              value={draft.yearLevelId}
            />
          )}
        </div>
        <PlanLines form={form} heads={usable} problems={problems} />
        <PlanInstalments form={form} problems={problems} />
      </form>
    </Modal>
  );
}
