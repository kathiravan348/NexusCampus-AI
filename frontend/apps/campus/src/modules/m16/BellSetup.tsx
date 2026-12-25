import { BellScheduleInputSchema, type BellPeriod } from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import { useCreateBells } from "@nexus/services";
import { Button, Checkbox, Input } from "@nexus/ui-core";
import { useState } from "react";
import { ActionResult, ConfirmButton, useOnlineAction } from "../../app/OnlineAction";

const blank: BellPeriod = { code: "", label: "", start: "", end: "", isBreak: false };

export function BellSetup({ institutionId }: { institutionId: string }) {
  const t = useText();
  const save = useCreateBells();
  const action = useOnlineAction();
  const [name, setName] = useState("");
  const [periods, set] = useState([blank]);
  const data = BellScheduleInputSchema.safeParse({ institutionId, name, periods });
  const edit = (at: number, patch: Partial<BellPeriod>) =>
    set((old) => old.map((p, i) => (i === at ? { ...p, ...patch } : p)));
  return (
    <div>
      <ConfirmButton
        action={action}
        title={t("m16.setup.bells")}
        label={t("m16.setup.bells")}
        confirmLabel={t("common.save")}
        description={t("m16.setup.check")}
        ready={data.success}
        keepOnFailure
        onConfirm={() =>
          action.run(async () => {
            if (!data.success) return;
            await save.mutateAsync(data.data);
            setName("");
            set([blank]);
          }, "m16.setup.saved")
        }
      >
        <div className="space-y-3">
          <Input
            label={t("common.name")}
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
            maxLength={200}
          />
          {periods.map((p, i) => (
            <fieldset key={i} className="grid min-w-0 gap-2 border-t pt-2 sm:grid-cols-2">
              <Input
                label={t("m15.addDialog.code")}
                value={p.code}
                onChange={(e) => edit(i, { code: e.target.value })}
                required
                maxLength={32}
              />
              <Input
                label={t("m16.setup.label")}
                value={p.label}
                onChange={(e) => edit(i, { label: e.target.value })}
                required
                maxLength={40}
              />
              <Input
                type="time"
                label={t("m16.addDialog.start")}
                value={p.start}
                onChange={(e) => edit(i, { start: e.target.value })}
                required
              />
              <Input
                type="time"
                label={t("m16.addDialog.end")}
                value={p.end}
                onChange={(e) => edit(i, { end: e.target.value })}
                required
              />
              <Checkbox
                label={t("m16.bells.break")}
                checked={p.isBreak}
                onCheckedChange={(v) => edit(i, { isBreak: v === true })}
              />
            </fieldset>
          ))}
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="secondary"
              disabled={periods.length >= 20}
              onClick={() => set([...periods, { ...blank, start: periods.at(-1)!.end }])}
            >
              {t("m16.setup.add")}
            </Button>
            <Button
              type="button"
              variant="ghost"
              disabled={periods.length <= 1}
              onClick={() => set(periods.slice(0, -1))}
            >
              {t("m16.setup.drop")}
            </Button>
          </div>
        </div>
        {action.result && !action.result.ok && <ActionResult action={action} />}
      </ConfirmButton>
      {action.result?.ok && <ActionResult action={action} />}
    </div>
  );
}
