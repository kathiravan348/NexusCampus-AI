import { useText, type MessageKey } from "@nexus/i18n";
import { Button, IconButton, Input } from "@nexus/ui-core";
import { Plus, Trash2 } from "lucide-react";
import { useFieldArray, type UseFormReturn } from "react-hook-form";
import { fieldKey } from "../m15/structureForm";
import { basisPointsToPercent } from "./feeForm";
import { planInput, type PlanDraft } from "./planForm";

/** What is wrong with the list as a whole; each field alone is right by then. */
function listProblem(rows: ReturnType<typeof planInput>["instalments"], shares: number) {
  const codes = new Set(rows.map((row) => row.code.toLowerCase()));
  const key: MessageKey =
    codes.size !== rows.length
      ? "m18.setup.codesWrong"
      : shares !== 10_000
        ? "m18.setup.sharesWrong"
        : "m18.setup.datesWrong";
  return key;
}

export interface PlanInstalmentsProps {
  readonly form: UseFormReturn<PlanDraft>;
  readonly problems: ReadonlySet<string>;
}

/** The instalments of a plan: a code, a due date and a share of the total. */
export function PlanInstalments({ form, problems }: PlanInstalmentsProps) {
  const t = useText();
  const rows = useFieldArray({ control: form.control, name: "instalments" });
  const { instalments } = planInput(form.watch());
  const shares = instalments.reduce((sum, item) => sum + item.sharePercentBasisPoints, 0);

  return (
    <fieldset className="space-y-3">
      <legend className="text-body font-semibold text-text-primary">
        {t("m18.plans.instalments")}
      </legend>
      <p className="text-body-sm text-text-secondary">{t("m18.setup.instalmentsHint")}</p>
      <ol className="space-y-3">
        {rows.fields.map((field, index) => {
          const wrong = (name: string) => problems.has(`instalments.${index}.${name}`);
          return (
            <li
              key={field.id}
              className="grid grid-cols-1 gap-2 rounded-md border border-border-default bg-bg-raised p-3 sm:grid-cols-[1fr_11rem_7rem_auto] sm:items-start"
            >
              <Input
                label={t("m15.addDialog.code")}
                required
                error={
                  wrong("code")
                    ? t(fieldKey(instalments[index]?.code, "m15.addDialog.codeInvalid"))
                    : undefined
                }
                {...form.register(`instalments.${index}.code`)}
              />
              <Input
                type="date"
                label={t("m18.setup.dueOn")}
                required
                error={wrong("dueOn") ? t("common.required") : undefined}
                {...form.register(`instalments.${index}.dueOn`)}
              />
              <Input
                numeric
                inputMode="decimal"
                label={t("m18.setup.share")}
                required
                error={wrong("sharePercentBasisPoints") ? t("m18.setup.shareInvalid") : undefined}
                {...form.register(`instalments.${index}.share`)}
              />
              <IconButton
                type="button"
                variant="ghost"
                className="sm:mt-6"
                disabled={rows.fields.length === 1}
                icon={<Trash2 className="h-4 w-4 text-danger-text" />}
                aria-label={t("m18.setup.removeInstalment", { place: index + 1 })}
                onClick={() => rows.remove(index)}
              />
            </li>
          );
        })}
      </ol>
      {problems.has("instalments") && (
        <p role="alert" className="text-body-sm font-medium text-danger-text">
          {t(listProblem(instalments, shares))}
        </p>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2">
        {rows.fields.length < 24 && (
          <Button
            type="button"
            size="sm"
            variant="secondary"
            onClick={() =>
              rows.append({ code: `INST${rows.fields.length + 1}`, dueOn: "", share: "" })
            }
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            {t("m18.setup.addInstalment")}
          </Button>
        )}
        {Number.isFinite(shares) && (
          <p role="status" className="text-body-sm font-medium text-text-primary">
            {t("m18.setup.shareTotal", { percent: basisPointsToPercent(shares) })}
          </p>
        )}
      </div>
    </fieldset>
  );
}
