import { LeaderSetupSchema } from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import { useLeaderAction, useLeaderSetup } from "@nexus/services";
import { Button, Input, Modal, Select } from "@nexus/ui-core";
import { useState } from "react";
import { useOnline } from "../../app/RouteGuard";
import { TimeQueryState } from "../m49/StaffPicker";
import { m52ErrorKey } from "./actionError";
export function LeaderSetup({ id }: { readonly id: string }) {
  const t = useText();
  const online = useOnline();
  const [open, setOpen] = useState(false);
  const [choice, choose] = useState<string>();
  const [age, setAge] = useState<string>();
  const query = useLeaderSetup(open ? id : null);
  const save = useLeaderAction();
  const leaderId = choice ?? query.data?.leaderId ?? "";
  const minimum = age ?? String(query.data?.minimumAge ?? "");
  const input = LeaderSetupSchema.safeParse({
    leaderId: leaderId || null,
    minimumAge: leaderId ? Number(minimum) : null,
  });
  return (
    <Modal
      title={t("m52.leader.title")}
      description={t("m52.leader.help")}
      open={open}
      onOpenChange={(value) => {
        setOpen(value);
        choose(undefined);
        setAge(undefined);
        save.reset();
      }}
      trigger={
        <Button variant="secondary" className="min-h-11" disabled={!online}>
          {t("m52.leader.title")}
        </Button>
      }
    >
      {open &&
        (!query.data || query.isError ? (
          <TimeQueryState query={query} />
        ) : (
          <div className="space-y-3">
            <Select
              label={t("m52.leader.title")}
              value={leaderId}
              onChange={(e) => choose(e.target.value)}
              options={[
                { value: "", label: t("m52.duty.clear") },
                ...query.data.candidates.map((x) => ({ value: x.id, label: x.name })),
              ]}
            />
            {leaderId && (
              <Input
                type="number"
                label={t("m52.leader.age")}
                min={1}
                max={99}
                value={minimum}
                onChange={(e) => setAge(e.target.value)}
              />
            )}
            {save.isError && <p role="alert">{t(m52ErrorKey(save.error))}</p>}
            <Button
              disabled={!online || save.isPending || !input.success}
              onClick={() => {
                if (input.success)
                  save.mutate(
                    { tripId: id, input: input.data },
                    { onSuccess: () => setOpen(false) },
                  );
              }}
            >
              {t("common.save")}
            </Button>
          </div>
        ))}
    </Modal>
  );
}
