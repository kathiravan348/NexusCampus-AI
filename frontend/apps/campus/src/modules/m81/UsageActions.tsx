import {
  ESG_ACTIVITY_CATEGORY,
  ESG_CATEGORY_UNIT,
  EsgActivitySchema,
  EsgRecordInputSchema,
  type EsgActivity,
  type EsgResourceRecord,
} from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useAddEsgRecord, useMe, useRemoveEsgRecord, useTenant } from "@nexus/services";
import { Input, Select } from "@nexus/ui-core";
import { useState } from "react";
import { ActionResult, ConfirmButton, useOnlineAction } from "../../app/OnlineAction";
import { ACTIVITY_KEY } from "./shared";

const AMOUNT_KEY = {
  kwh: "m81.amount.kwh",
  litres: "m81.amount.litres",
  kg: "m81.amount.kg",
  km: "m81.amount.km",
} as const satisfies Readonly<Record<string, MessageKey>>;

export const useMayPrepare = () =>
  useMe().data?.permissions.includes("m81.sustainability.manage") ?? false;

/** A typed number, or nothing while the field is empty or not a number. */
export const numberOf = (value: string) => (value.trim() === "" ? undefined : Number(value));

export function ActivitySelect({
  value,
  onChange,
}: {
  readonly value: EsgActivity;
  readonly onChange: (activity: EsgActivity) => void;
}) {
  const t = useText();
  return (
    <Select
      label={t("m81.field.activity")}
      options={EsgActivitySchema.options.map((item) => ({
        value: item,
        label: t(ACTIVITY_KEY[item]),
      }))}
      value={value}
      onChange={(event) => onChange(EsgActivitySchema.parse(event.target.value))}
    />
  );
}

export interface Period {
  readonly periodStart: string;
  readonly periodEnd: string;
}

export function PeriodFields({
  value,
  onChange,
}: {
  readonly value: Period;
  readonly onChange: (period: Period) => void;
}) {
  const t = useText();
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <Input
        type="date"
        label={t("m81.field.from")}
        className="min-h-11"
        value={value.periodStart}
        onChange={(event) => onChange({ ...value, periodStart: event.target.value })}
      />
      <Input
        type="date"
        label={t("m81.field.to")}
        className="min-h-11"
        value={value.periodEnd}
        onChange={(event) => onChange({ ...value, periodEnd: event.target.value })}
      />
    </div>
  );
}

const EMPTY = {
  institutionId: "",
  activity: "electricity" as EsgActivity,
  quantity: "",
  people: "",
  period: { periodStart: "", periodEnd: "" } as Period,
};

/** Enters one total. The server gives unit and category, and refuses a period that overlaps (D278). */
export function AddUsage() {
  const t = useText();
  const action = useOnlineAction();
  const add = useAddEsgRecord();
  const institutions = useTenant().data?.institutions ?? [];
  const [form, setForm] = useState(EMPTY);
  const category = ESG_ACTIVITY_CATEGORY[form.activity];
  const institutionId = form.institutionId || institutions[0]?.id;
  const input = EsgRecordInputSchema.safeParse({
    institutionId,
    activity: form.activity,
    quantity: numberOf(form.quantity),
    participantCount: category === "travel" ? numberOf(form.people) : null,
    ...form.period,
  }).data;
  if (!useMayPrepare()) return null;
  return (
    <div className="space-y-2">
      <ConfirmButton
        action={action}
        label={t("m81.usage.add")}
        title={t("m81.usage.add")}
        description={t("m81.usage.addBody")}
        ready={input !== undefined}
        keepOnFailure
        onOpen={() => setForm(EMPTY)}
        onConfirm={async () =>
          input !== undefined && action.run(() => add.mutateAsync(input), "m81.action.saved")
        }
      >
        <div className="max-h-96 space-y-3 overflow-y-auto p-1">
          {institutions.length > 1 && (
            <Select
              label={t("m81.field.institution")}
              options={institutions.map(({ id, name }) => ({ value: id, label: name }))}
              value={institutionId}
              onChange={(event) => setForm({ ...form, institutionId: event.target.value })}
            />
          )}
          <ActivitySelect
            value={form.activity}
            onChange={(activity) => setForm({ ...form, activity })}
          />
          <Input
            type="number"
            inputMode="decimal"
            min={0}
            label={t(AMOUNT_KEY[ESG_CATEGORY_UNIT[category]])}
            className="min-h-11"
            value={form.quantity}
            onChange={(event) => setForm({ ...form, quantity: event.target.value })}
          />
          {category === "travel" && (
            <Input
              type="number"
              inputMode="numeric"
              min={5}
              label={t("m81.field.people")}
              description={t("m81.field.peopleHint")}
              className="min-h-11"
              value={form.people}
              onChange={(event) => setForm({ ...form, people: event.target.value })}
            />
          )}
          <PeriodFields value={form.period} onChange={(period) => setForm({ ...form, period })} />
          {action.result?.ok === false && <ActionResult action={action} />}
        </div>
      </ConfirmButton>
      <ActionResult action={action} />
    </div>
  );
}

/** Removes a typed or imported entry; what a meter sent stays. */
export function RemoveUsage({ row }: { readonly row: EsgResourceRecord }) {
  const t = useText();
  const action = useOnlineAction();
  const remove = useRemoveEsgRecord();
  if (!useMayPrepare() || row.source === "meter") return null;
  return (
    <div className="space-y-2">
      <ConfirmButton
        action={action}
        label={t("m81.usage.remove")}
        title={t("m81.usage.removeTitle")}
        description={t("m81.usage.removeBody")}
        danger
        onConfirm={() => action.run(() => remove.mutateAsync(row.id), "m81.action.saved")}
      />
      <ActionResult action={action} />
    </div>
  );
}
