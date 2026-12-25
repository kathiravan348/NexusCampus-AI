import { RoomInputSchema, RoomKindSchema } from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useTenant, useCreateRoom } from "@nexus/services";
import { Input, Select } from "@nexus/ui-core";
import { useState } from "react";
import { ActionResult, ConfirmButton, useOnlineAction } from "../../app/OnlineAction";

export function RoomSetup({
  institutionId,
  labels,
}: {
  institutionId: string;
  labels: Readonly<Record<string, MessageKey>>;
}) {
  const t = useText();
  const campuses = (useTenant().data?.campuses ?? []).filter(
    (c) => c.institutionId === institutionId,
  );
  const action = useOnlineAction();
  const save = useCreateRoom();
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [kind, setKind] = useState("classroom");
  const [capacity, setCapacity] = useState("");
  const [campus, setCampus] = useState("");
  const data = RoomInputSchema.safeParse({
    institutionId,
    campusId: campus || null,
    code,
    name,
    kind,
    capacity: capacity ? Number(capacity) : null,
  });
  return (
    <div>
      <ConfirmButton
        action={action}
        title={t("m16.setup.room")}
        label={t("m16.setup.room")}
        confirmLabel={t("common.save")}
        description={t("m15.addDialog.codeHint")}
        ready={data.success}
        keepOnFailure
        onConfirm={() =>
          action.run(async () => {
            if (!data.success) return;
            await save.mutateAsync(data.data);
            setName("");
            setCode("");
            setCapacity("");
          }, "m16.setup.saved")
        }
      >
        <div className="space-y-3">
          <Input
            label={t("m15.addDialog.code")}
            value={code}
            onChange={(e) => setCode(e.target.value)}
            required
            maxLength={32}
          />
          <Input
            label={t("common.name")}
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
            maxLength={200}
          />
          <Select
            label={t("m15.addDialog.campus")}
            options={[
              { label: t("m15.addDialog.campusNone"), value: "" },
              ...campuses.map((c) => ({ label: c.name, value: c.id })),
            ]}
            value={campus}
            onChange={(e) => setCampus(e.target.value)}
          />
          <Select
            label={t("m16.setup.kind")}
            options={RoomKindSchema.options.map((k) => ({ label: t(labels[k]!), value: k }))}
            value={kind}
            onChange={(e) => setKind(e.target.value)}
          />
          <Input
            type="number"
            min={1}
            max={5000}
            label={t("m15.addDialog.capacity")}
            value={capacity}
            onChange={(e) => setCapacity(e.target.value)}
          />
        </div>
        {action.result && !action.result.ok && <ActionResult action={action} />}
      </ConfirmButton>
      {action.result?.ok && <ActionResult action={action} />}
    </div>
  );
}
