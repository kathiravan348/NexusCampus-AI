import {
  ConcessionInputSchema,
  ConcessionModeSchema,
  type ConcessionInput,
  type FeePlan,
} from "@nexus/contracts";
import { formatMoney, isPseudoLocale, SOURCE_LOCALE, useText, type MessageKey } from "@nexus/i18n";
import { useGiveConcession } from "@nexus/services";
import { Input, Modal, Select, Textarea, useToast } from "@nexus/ui-core";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { useRuntime } from "../../app/TenantRuntime";
import { FormAlert, FormFooter, fieldKey, refusedPath } from "../m15/structureForm";
import { CONCESSION_KIND_KEY, CONCESSION_MODE_KEY } from "./concessionKinds";
import { focusFirstProblem, percentToBasisPoints, problemsOf } from "./feeForm";
import { defaultReceivedAtLocal, majorToMinor } from "./PaymentsTab";
import { LearnerField } from "../../app/PersonField";

const FORM = "m18-concession-form";

export interface ConcessionDialogProps {
  readonly plans: readonly FeePlan[];
  readonly online: boolean;
  readonly onClose: () => void;
}

/** Gives a learner a concession on a fee plan (NEX-806). The reason is sent, and never shown again here (V-7). */
export function ConcessionDialog({ plans, online, onClose }: ConcessionDialogProps) {
  const t = useText();
  const toast = useToast();
  const { locale } = useRuntime();
  const give = useGiveConcession();
  const [tried, setTried] = useState(false);
  const [alert, setAlert] = useState<MessageKey | null>(null);
  const { register, handleSubmit, watch, setValue } = useForm({
    defaultValues: {
      learnerId: "",
      feePlanId: plans[0]?.id ?? "",
      kind: "sibling" as ConcessionInput["kind"],
      mode: "percent" as ConcessionInput["mode"],
      value: "",
      reason: "",
      validFrom: defaultReceivedAtLocal().slice(0, 10),
      validTo: "",
    },
  });
  const form = watch();
  const plan = plans.find((row) => row.id === form.feePlanId);
  const currency = plan?.currency ?? "";
  const planTotal = (plan?.lines ?? []).reduce((sum, line) => sum + line.amount, 0);
  const percent = form.mode === "percent";
  const draft = {
    ...form,
    value: percent ? percentToBasisPoints(form.value) : majorToMinor(form.value, currency),
    validTo: form.validTo || null,
  };
  const problems = tried ? problemsOf(ConcessionInputSchema, draft) : new Set<string>();
  const tooLarge = !percent && draft.value > planTotal;
  const onSubmit = handleSubmit(async () => {
    setTried(true);
    setAlert(null);
    const parsed = ConcessionInputSchema.safeParse(draft);
    if (!parsed.success || tooLarge) return focusFirstProblem(FORM);
    try {
      await give.mutateAsync(parsed.data);
      toast.show({ tone: "success", title: t("m15.write.saved") });
      onClose();
    } catch (error) {
      const refused = refusedPath(error);
      if (refused?.conflict) setAlert("m18.concession.overlap");
      else setAlert("m15.write.saveFailed");
    }
  });

  return (
    <Modal
      open
      onOpenChange={(open) => !open && onClose()}
      title={t("m18.concession.give")}
      footer={
        <FormFooter
          form={FORM}
          online={online}
          busy={give.isPending}
          submitLabel={t("common.save")}
          onClose={onClose}
        />
      }
    >
      <form id={FORM} onSubmit={(e) => void onSubmit(e)} noValidate className="space-y-4">
        <FormAlert messageKey={alert} />
        <Select
          label={t("m18.concession.plan")}
          required
          options={plans.map((row) => ({ value: row.id, label: row.name }))}
          {...register("feePlanId", { onChange: () => setValue("learnerId", "") })}
        />
        <LearnerField
          label={t("m18.recordDialog.learner")}
          required
          placeholder={t("m18.concession.chooseLearner")}
          {...(plan ? { filter: { institutionId: plan.institutionId } } : {})}
          {...(problems.has("learnerId") ? { error: t("common.required") } : {})}
          value={form.learnerId}
          onChange={(id) => setValue("learnerId", id)}
        />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Select
            label={t("m15.addDialog.kind")}
            required
            options={ConcessionInputSchema.shape.kind.options.map((value) => ({
              value,
              label: t(CONCESSION_KIND_KEY[value]),
            }))}
            {...register("kind")}
          />
          <Select
            label={t("m18.concession.mode")}
            required
            options={ConcessionModeSchema.options.map((value) => ({
              value,
              label: t(CONCESSION_MODE_KEY[value]),
            }))}
            {...register("mode", { onChange: () => setValue("value", "") })}
          />
        </div>
        <Input
          numeric
          inputMode="decimal"
          label={percent ? t("m18.concession.percent") : t("m18.concession.amount", { currency })}
          required
          error={
            !tried
              ? undefined
              : tooLarge
                ? t("m18.concession.tooLarge", {
                    amount: formatMoney(
                      planTotal,
                      currency,
                      isPseudoLocale(locale) ? SOURCE_LOCALE : locale,
                    ),
                  })
                : problems.has("value")
                  ? t(percent ? "m18.concession.percentInvalid" : "m18.concession.amountInvalid")
                  : undefined
          }
          {...register("value")}
        />
        <Textarea
          label={t("m18.concession.reason")}
          description={t("m18.concession.reasonHint")}
          required
          maxLength={300}
          error={
            problems.has("reason")
              ? t(fieldKey(form.reason, "m18.concession.reasonInvalid"))
              : undefined
          }
          {...register("reason")}
        />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Input
            type="date"
            label={t("m18.concession.firstDay")}
            required
            error={problems.has("validFrom") ? t("common.required") : undefined}
            {...register("validFrom")}
          />
          <Input
            type="date"
            label={t("m18.concession.lastDay")}
            description={t("m18.concession.lastDayHint")}
            error={problems.has("validTo") ? t("m18.concession.lastDayInvalid") : undefined}
            {...register("validTo")}
          />
        </div>
      </form>
    </Modal>
  );
}
