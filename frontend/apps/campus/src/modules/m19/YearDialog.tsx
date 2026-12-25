import { FinancialYearInputSchema, type FinancialYear, type Institution } from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useSaveFinancialYear } from "@nexus/services";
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
import { focusFirstProblem, problemsOf } from "../m18/feeForm";

const FORM = "m19-year-form";

export interface YearDialogProps {
  /** `null` adds a year. */
  readonly year: FinancialYear | null;
  readonly institutions: readonly Institution[];
  readonly online: boolean;
  readonly onClose: () => void;
}

/** Adds or changes a financial year (NEX-808). */
export function YearDialog({ year, institutions, online, onClose }: YearDialogProps) {
  const t = useText();
  const toast = useToast();
  const save = useSaveFinancialYear();
  const [tried, setTried] = useState(false);
  const [alert, setAlert] = useState<MessageKey | null>(null);
  const { register, handleSubmit, watch } = useForm({
    defaultValues: {
      institutionId: year?.institutionId ?? institutions[0]?.id ?? "",
      name: year?.name ?? "",
      startsOn: year?.startsOn ?? "",
      endsOn: year?.endsOn ?? "",
    },
  });
  const draft = watch();
  const problems = tried ? problemsOf(FinancialYearInputSchema, draft) : new Set<string>();
  // The dates of a closed year, or of one with opening balances, stay.
  const fixed = year !== null && (year.status === "closed" || year.openingCurrencies.length > 0);

  const onSubmit = handleSubmit(async () => {
    setTried(true);
    setAlert(null);
    const parsed = FinancialYearInputSchema.safeParse(draft);
    if (!parsed.success) return focusFirstProblem(FORM);
    try {
      await save.mutateAsync({ id: year?.id ?? null, input: parsed.data });
      toast.show({ tone: "success", title: t("m15.write.saved") });
      onClose();
    } catch (error) {
      setAlert(
        refusedPath(error)?.path === "startsOn" ? "m19.years.datesRefused" : "m15.write.saveFailed",
      );
    }
  });

  return (
    <Modal
      open
      onOpenChange={(open) => !open && onClose()}
      title={t(year ? "m19.years.edit" : "m19.years.add")}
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
        {!year && <p className="text-body-sm text-text-secondary">{t("m19.years.addNote")}</p>}
        {!year && institutions.length > 1 && (
          <Select
            label={t("m19.post.institution")}
            required
            options={institutionOptions(institutions)}
            {...register("institutionId")}
          />
        )}
        <Input
          label={t("m15.addDialog.name")}
          required
          maxLength={40}
          error={problems.has("name") ? t("common.required") : undefined}
          {...register("name")}
        />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Input
            type="date"
            label={t("m19.years.startsOn")}
            required
            readOnly={fixed}
            error={problems.has("startsOn") ? t("common.required") : undefined}
            {...register("startsOn")}
          />
          <Input
            type="date"
            label={t("m19.years.endsOn")}
            required
            readOnly={fixed}
            error={
              problems.has("endsOn")
                ? t(fieldKey(draft.endsOn, "m19.years.endsOnInvalid"))
                : undefined
            }
            {...register("endsOn")}
          />
        </div>
        {fixed && <p className="text-body-sm text-text-secondary">{t("m19.years.datesFixed")}</p>}
      </form>
    </Modal>
  );
}
