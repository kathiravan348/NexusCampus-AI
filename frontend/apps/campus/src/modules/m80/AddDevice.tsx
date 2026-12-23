import { IotDeviceInputSchema, type IotDeviceInput } from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useAddIotDevice, useIotEdgeNodeOptions } from "@nexus/services";
import { Input, Select } from "@nexus/ui-core";
import { useState } from "react";
import { ActionResult, ConfirmButton, useOnlineAction } from "../../app/OnlineAction";
import { TimeQueryState } from "../m49/StaffPicker";
import { KIND_KEY } from "./shared";

const UTILITY_KEY = {
  electricity: "m80.utility.electricity",
  water: "m80.utility.water",
  gas: "m80.utility.gas",
  solar: "m80.utility.solar",
} as const satisfies Readonly<Record<NonNullable<IotDeviceInput["utility"]>, MessageKey>>;

const KINDS = Object.keys(KIND_KEY) as IotDeviceInput["kind"][];
const UTILITIES = Object.keys(UTILITY_KEY) as (keyof typeof UTILITY_KEY)[];
const EMPTY: IotDeviceInput = {
  name: "",
  kind: "environment_sensor",
  externalId: "",
  edgeNodeId: null,
  utility: null,
};

/** Adds a device. It starts working only with its first certificate (D277). Mounted only with the manage right. */
export function AddDevice() {
  const t = useText();
  const action = useOnlineAction();
  const add = useAddIotDevice();
  const [form, setForm] = useState(EMPTY);
  const input = IotDeviceInputSchema.safeParse(form).data;
  return (
    <div className="space-y-2">
      <ConfirmButton
        action={action}
        label={t("m80.device.add")}
        title={t("m80.device.add")}
        description={t("m80.device.addBody")}
        ready={input !== undefined}
        keepOnFailure
        onOpen={() => setForm(EMPTY)}
        onConfirm={async () =>
          input !== undefined && action.run(() => add.mutateAsync(input), "m80.device.added")
        }
      >
        <div className="max-h-96 space-y-3 overflow-y-auto p-1">
          <Input
            label={t("m80.device.name")}
            description={t("m80.device.nameHint")}
            className="min-h-11"
            maxLength={100}
            value={form.name}
            onChange={(event) => setForm({ ...form, name: event.target.value })}
          />
          <Select
            label={t("m80.device.kind")}
            options={KINDS.map((value) => ({ value, label: t(KIND_KEY[value]) }))}
            value={form.kind}
            onChange={(event) => {
              const kind = event.target.value as IotDeviceInput["kind"];
              const utility = kind === "energy_meter" ? "electricity" : null;
              setForm({ ...form, kind, edgeNodeId: null, utility });
            }}
          />
          {form.kind === "access_reader" && (
            <ServerPicker
              value={form.edgeNodeId}
              onChange={(edgeNodeId) => setForm({ ...form, edgeNodeId })}
            />
          )}
          {form.utility !== null && (
            <Select
              label={t("m80.device.measures")}
              options={UTILITIES.map((value) => ({ value, label: t(UTILITY_KEY[value]) }))}
              value={form.utility}
              onChange={(event) =>
                setForm({ ...form, utility: event.target.value as keyof typeof UTILITY_KEY })
              }
            />
          )}
          <Input
            label={t("m80.device.serial")}
            className="min-h-11"
            dir="ltr"
            maxLength={120}
            value={form.externalId}
            onChange={(event) => setForm({ ...form, externalId: event.target.value })}
          />
          {action.result?.ok === false && <ActionResult action={action} />}
        </div>
      </ConfirmButton>
      <ActionResult action={action} />
    </div>
  );
}

function ServerPicker({
  value,
  onChange,
}: {
  readonly value: string | null;
  readonly onChange: (id: string | null) => void;
}) {
  const t = useText();
  const query = useIotEdgeNodeOptions(true);
  if (!query.data) return <TimeQueryState query={query} />;
  if (query.data.length === 0) return <p>{t("m80.device.noServer")}</p>;
  return (
    <Select
      label={t("m80.device.server")}
      options={[
        { value: "", label: t("m80.device.chooseServer") },
        ...query.data.map(({ id, name }) => ({ value: id, label: name })),
      ]}
      value={value ?? ""}
      onChange={(event) => onChange(event.target.value || null)}
    />
  );
}
