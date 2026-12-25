import { FeeHeadInputSchema, type FeeHead, type Institution } from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import { useSaveFeeHead } from "@nexus/services";
import { Checkbox, Input, Modal, Select, useToast } from "@nexus/ui-core";
import { useState } from "react";
import { Controller, useForm } from "react-hook-form";
import {
  FormAlert,
  FormFooter,
  fieldKey,
  institutionOptions,
  refusedPath,
} from "../m15/structureForm";
import {
  basisPointsToPercent,
  focusFirstProblem,
  percentToBasisPoints,
  problemsOf,
} from "./feeForm";

const FORM = "m18-head-form";

export interface HeadDialogProps {
  /** `null` adds a fee head. */
  readonly head: FeeHead | null;
  readonly institutions: readonly Institution[];
  readonly online: boolean;
  readonly onClose: () => void;
}

/** Adds or changes a fee head (NEX-806). */
export function HeadDialog({ head, institutions, online, onClose }: HeadDialogProps) {
  const t = useText();
  const toast = useToast();
  const save = useSaveFeeHead();
  const [tried, setTried] = useState(false);
  const [takenCode, setTakenCode] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const { register, control, handleSubmit, watch } = useForm({
    defaultValues: {
      institutionId: head?.institutionId ?? institutions[0]?.id ?? "",
      code: head?.code ?? "",
      name: head?.name ?? "",
      taxRate: basisPointsToPercent(head?.taxRateBasisPoints ?? 0),
      refundable: head?.refundable ?? false,
      active: head?.active ?? true,
    },
  });
  const { taxRate, ...fields } = watch();
  const draft = { ...fields, taxRateBasisPoints: percentToBasisPoints(taxRate) };
  const problems = tried ? problemsOf(FeeHeadInputSchema, draft) : new Set<string>();
  const codeTaken = takenCode !== null && takenCode === draft.code;

  const onSubmit = handleSubmit(async () => {
    setTried(true);
    setFailed(false);
    const parsed = FeeHeadInputSchema.safeParse(draft);
    if (!parsed.success) return focusFirstProblem(FORM);
    try {
      await save.mutateAsync({ id: head?.id ?? null, input: parsed.data });
      toast.show({ tone: "success", title: t("m15.write.saved") });
      onClose();
    } catch (error) {
      const refused = refusedPath(error);
      if (refused?.conflict && refused.path === "code") {
        setTakenCode(draft.code);
        focusFirstProblem(FORM);
      } else setFailed(true);
    }
  });

  return (
    <Modal
      open
      onOpenChange={(open) => !open && onClose()}
      title={t(head ? "m18.setup.editHead" : "m18.setup.addHead")}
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
        {!head && institutions.length > 1 && (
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
          error={
            problems.has("name") ? t(fieldKey(draft.name, "m15.addDialog.nameInvalid")) : undefined
          }
          {...register("name")}
        />
        <Input
          label={t("m15.addDialog.code")}
          description={t("m15.addDialog.codeHint")}
          required
          error={
            codeTaken
              ? t("m15.write.codeTaken")
              : problems.has("code")
                ? t(fieldKey(draft.code, "m15.addDialog.codeInvalid"))
                : undefined
          }
          {...register("code")}
        />
        <Input
          numeric
          inputMode="decimal"
          label={t("m18.setup.taxRate")}
          required
          error={problems.has("taxRateBasisPoints") ? t("m18.setup.taxRateInvalid") : undefined}
          {...register("taxRate")}
        />
        <Controller
          control={control}
          name="refundable"
          render={({ field }) => (
            <Checkbox
              label={t("m18.plans.refundable")}
              description={t("m18.setup.refundableHint")}
              checked={field.value}
              onCheckedChange={(checked) => field.onChange(checked === true)}
            />
          )}
        />
        <Controller
          control={control}
          name="active"
          render={({ field }) => (
            <Checkbox
              label={t("m15.write.active")}
              description={t("m18.setup.activeHint")}
              checked={field.value}
              onCheckedChange={(checked) => field.onChange(checked === true)}
            />
          )}
        />
      </form>
    </Modal>
  );
}
