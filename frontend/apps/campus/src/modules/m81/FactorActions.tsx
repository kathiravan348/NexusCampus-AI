import {
  ESG_ACTIVITY_CATEGORY,
  ESG_CATEGORY_UNIT,
  EsgFactorInputSchema,
  type EsgActivity,
  type EsgEmissionFactor,
} from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useAddEsgFactor, useRemoveEsgFactor } from "@nexus/services";
import { Input } from "@nexus/ui-core";
import { useState } from "react";
import { ActionResult, ConfirmButton, useOnlineAction } from "../../app/OnlineAction";
import { ActivitySelect, numberOf, useMayPrepare } from "./UsageActions";

const PER_KEY = {
  kwh: "m81.per.kwh",
  litres: "m81.per.litres",
  kg: "m81.per.kg",
  km: "m81.per.km",
} as const satisfies Readonly<Record<string, MessageKey>>;

const EMPTY = { activity: "electricity" as EsgActivity, value: "", source: "", validFrom: "" };

/** Adds the institution's own factor, which takes over from the day it starts (D278). */
export function AddFactor() {
  const t = useText();
  const action = useOnlineAction();
  const add = useAddEsgFactor();
  const [form, setForm] = useState(EMPTY);
  const input = EsgFactorInputSchema.safeParse({
    activity: form.activity,
    kgCo2ePerUnit: numberOf(form.value),
    sourceLabel: form.source,
    validFrom: form.validFrom,
  }).data;
  if (!useMayPrepare()) return null;
  return (
    <div className="space-y-2">
      <ConfirmButton
        action={action}
        label={t("m81.factor.add")}
        title={t("m81.factor.add")}
        description={t("m81.factor.addBody")}
        ready={input !== undefined}
        keepOnFailure
        onOpen={() => setForm(EMPTY)}
        onConfirm={async () =>
          input !== undefined && action.run(() => add.mutateAsync(input), "m81.action.saved")
        }
      >
        <div className="space-y-3">
          <ActivitySelect
            value={form.activity}
            onChange={(activity) => setForm({ ...form, activity })}
          />
          <Input
            type="number"
            inputMode="decimal"
            min={0}
            step="any"
            label={t(PER_KEY[ESG_CATEGORY_UNIT[ESG_ACTIVITY_CATEGORY[form.activity]]])}
            className="min-h-11"
            value={form.value}
            onChange={(event) => setForm({ ...form, value: event.target.value })}
          />
          <Input
            label={t("m81.field.source")}
            description={t("m81.field.sourceHint")}
            className="min-h-11"
            maxLength={200}
            value={form.source}
            onChange={(event) => setForm({ ...form, source: event.target.value })}
          />
          <Input
            type="date"
            label={t("m81.field.validFrom")}
            className="min-h-11"
            value={form.validFrom}
            onChange={(event) => setForm({ ...form, validFrom: event.target.value })}
          />
          {action.result?.ok === false && <ActionResult action={action} />}
        </div>
      </ConfirmButton>
      <ActionResult action={action} />
    </div>
  );
}

/** Removes an own factor that no report uses; the one before it counts again. */
export function RemoveFactor({ row }: { readonly row: EsgEmissionFactor }) {
  const t = useText();
  const action = useOnlineAction();
  const remove = useRemoveEsgFactor();
  if (!useMayPrepare() || row.tenantId === null || row.validTo !== null) return null;
  return (
    <div className="space-y-2">
      <ConfirmButton
        action={action}
        label={t("m81.factor.remove")}
        title={t("m81.factor.removeTitle")}
        description={t("m81.factor.removeBody")}
        danger
        onConfirm={() => action.run(() => remove.mutateAsync(row.id), "m81.action.saved")}
      />
      <ActionResult action={action} />
    </div>
  );
}
