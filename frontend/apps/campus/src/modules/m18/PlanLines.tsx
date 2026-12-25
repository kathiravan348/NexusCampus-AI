import type { FeeHead } from "@nexus/contracts";
import { formatMoney, isPseudoLocale, SOURCE_LOCALE, useText } from "@nexus/i18n";
import { Button, IconButton, Input, Select } from "@nexus/ui-core";
import { Plus, Trash2 } from "lucide-react";
import { useFieldArray, type UseFormReturn } from "react-hook-form";
import { useRuntime } from "../../app/TenantRuntime";
import { planInput, type PlanDraft } from "./planForm";

export interface PlanLinesProps {
  readonly form: UseFormReturn<PlanDraft>;
  /** Heads that may stand in the plan. */
  readonly heads: readonly FeeHead[];
  readonly problems: ReadonlySet<string>;
}

/** The fee lines of a plan: a head and its amount, with the total. */
export function PlanLines({ form, heads, problems }: PlanLinesProps) {
  const t = useText();
  const { locale } = useRuntime();
  const rows = useFieldArray({ control: form.control, name: "lines" });
  const draft = form.watch();
  const { currency, lines } = planInput(draft);
  const total = lines.reduce((sum, line) => sum + line.amount, 0);
  const options = [
    { value: "", label: t("m18.setup.chooseHead") },
    ...heads.map((head) => ({ value: head.id, label: head.name })),
  ];

  return (
    <fieldset className="space-y-3">
      <legend className="text-body font-semibold text-text-primary">
        {t("m18.plans.planLines")}
      </legend>
      <ol className="space-y-3">
        {rows.fields.map((field, index) => {
          const twice =
            problems.has("lines") &&
            draft.lines.findIndex((l) => l.feeHeadId === draft.lines[index]?.feeHeadId) !== index;
          return (
            <li
              key={field.id}
              className="grid grid-cols-1 gap-2 rounded-md border border-border-default bg-bg-raised p-3 sm:grid-cols-[1fr_10rem_auto] sm:items-start"
            >
              <Select
                label={t("m18.setup.feeHead")}
                required
                options={options}
                error={
                  twice
                    ? t("m18.setup.headTwice")
                    : problems.has(`lines.${index}.feeHeadId`)
                      ? t("common.required")
                      : undefined
                }
                {...form.register(`lines.${index}.feeHeadId`)}
                value={draft.lines[index]?.feeHeadId ?? ""}
              />
              <Input
                numeric
                inputMode="decimal"
                label={t("m18.setup.amount")}
                required
                error={
                  problems.has(`lines.${index}.amount`) ? t("m18.setup.amountInvalid") : undefined
                }
                {...form.register(`lines.${index}.amount`)}
              />
              <IconButton
                type="button"
                variant="ghost"
                className="sm:mt-6"
                disabled={rows.fields.length === 1}
                icon={<Trash2 className="h-4 w-4 text-danger-text" />}
                aria-label={t("m18.setup.removeLine", { place: index + 1 })}
                onClick={() => rows.remove(index)}
              />
            </li>
          );
        })}
      </ol>
      <div className="flex flex-wrap items-center justify-between gap-2">
        {rows.fields.length < 30 && (
          <Button
            type="button"
            size="sm"
            variant="secondary"
            onClick={() => rows.append({ feeHeadId: "", amount: "" })}
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            {t("m18.setup.addLine")}
          </Button>
        )}
        {/^[A-Z]{3}$/.test(currency) && Number.isSafeInteger(total) && (
          <p role="status" className="text-body-sm font-medium text-text-primary">
            {t("m18.setup.planTotal", {
              amount: formatMoney(total, currency, isPseudoLocale(locale) ? SOURCE_LOCALE : locale),
            })}
          </p>
        )}
      </div>
    </fieldset>
  );
}
