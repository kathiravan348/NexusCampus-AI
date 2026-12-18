import { SquadInputSchema, type SportTeam } from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useSetSquad } from "@nexus/services";
import { Button, Input, Modal, Select, Switch } from "@nexus/ui-core";
import { useState, type FormEvent } from "react";
import { useOnline } from "../../app/RouteGuard";
import { m65ErrorKey, serverFieldPaths, useM65Permission } from "./actionError";
import { DialogFooter, FormStatus, useLearnerOptions } from "./TeamsTab";

type SquadDraft = { readonly key: string; learnerId: string; position: string; captain: boolean };

function SquadForm({
  team,
  onClose,
  onSuccess,
}: {
  readonly team: SportTeam;
  readonly onClose: () => void;
  readonly onSuccess: () => void;
}) {
  const t = useText();
  const online = useOnline();
  const learnerOptions = useLearnerOptions();
  const setSquad = useSetSquad();
  const [rows, setRows] = useState<SquadDraft[]>(() =>
    team.squad.map((m, idx) => ({
      key: `${m.learnerId}-${idx}`,
      learnerId: m.learnerId,
      position: m.position ?? "",
      captain: m.captain,
    })),
  );
  const [squadError, setSquadError] = useState<MessageKey | null>(null);
  const [submitError, setSubmitError] = useState<MessageKey | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!online) return setSubmitError("m65.action.offline");
    const ids = rows.map((r) => r.learnerId);
    if (ids.some((id) => !id) || new Set(ids).size !== ids.length) {
      return (setSquadError("m65.squad.error.duplicateLearner"), setSubmitError(null));
    }
    if (rows.filter((r) => r.captain).length > 1) {
      return (setSquadError("m65.squad.error.oneCaptain"), setSubmitError(null));
    }
    const parsed = SquadInputSchema.safeParse({
      squad: rows.map((r) => ({
        learnerId: r.learnerId,
        position: r.position.trim() || null,
        captain: r.captain,
      })),
    });
    if (!parsed.success) return setSubmitError("m65.action.invalid");
    setSquadError(null);
    setSubmitError(null);
    try {
      await setSquad.mutateAsync({ teamId: team.id, input: parsed.data });
      onClose();
      onSuccess();
    } catch (err) {
      if (serverFieldPaths(err).has("squad"))
        return (setSquadError("m65.squad.error.oneCaptain"), setSubmitError(null));
      setSubmitError(m65ErrorKey(err));
    }
  }

  const updateRow = (idx: number, patch: Partial<SquadDraft>) => {
    setRows((prev) => prev.map((item, i) => (i === idx ? { ...item, ...patch } : item)));
    setSquadError(null);
  };

  return (
    <form noValidate onSubmit={(e) => void handleSubmit(e)} className="space-y-3">
      {learnerOptions.length === 0 ? (
        <p className="text-body-sm text-text-secondary">{t("m65.squad.error.noLearners")}</p>
      ) : (
        <div className="space-y-3">
          {rows.map((row, idx) => (
            <div key={row.key} className="space-y-2 rounded-md border border-border-default p-2.5">
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <Select
                  label={t("m65.squad.learnerIndex", { index: idx + 1 })}
                  options={learnerOptions}
                  value={row.learnerId}
                  required
                  className="min-h-11"
                  onChange={(e) => updateRow(idx, { learnerId: e.target.value })}
                />
                <Input
                  label={t("m65.squad.positionIndex", { index: idx + 1 })}
                  value={row.position}
                  maxLength={30}
                  className="min-h-11"
                  onChange={(e) => updateRow(idx, { position: e.target.value })}
                />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Switch
                  label={t("m65.squad.captainIndex", { index: idx + 1 })}
                  checked={row.captain}
                  containerClassName="min-h-11 items-center"
                  onCheckedChange={(captain) => updateRow(idx, { captain })}
                />
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  className="min-h-11"
                  onClick={() => (
                    setRows((prev) => prev.filter((_, i) => i !== idx)),
                    setSquadError(null)
                  )}
                >
                  {t("m65.squad.removeMember")}
                </Button>
              </div>
            </div>
          ))}
          <Button
            type="button"
            variant="secondary"
            size="sm"
            className="min-h-11"
            onClick={() => {
              const used = new Set(rows.map((r) => r.learnerId));
              const nextLearner =
                learnerOptions.find((o) => !used.has(o.value)) ?? learnerOptions[0];
              if (!nextLearner) return;
              setRows((prev) => [
                ...prev,
                {
                  key: globalThis.crypto.randomUUID(),
                  learnerId: nextLearner.value,
                  position: "",
                  captain: false,
                },
              ]);
              setSquadError(null);
            }}
          >
            {t("m65.squad.addMember")}
          </Button>
        </div>
      )}
      {squadError && (
        <p role="alert" className="text-body-sm text-danger-text">
          {t(squadError)}
        </p>
      )}
      <FormStatus online={online} error={submitError} />
      <DialogFooter
        busy={setSquad.isPending}
        disabled={!online}
        cancelLabel={t("common.cancel")}
        submitLabel={setSquad.isPending ? t("m65.action.saving") : t("m65.squad.save")}
        onCancel={onClose}
      />
    </form>
  );
}

/** Online-only modal to replace a team's squad (`m65.sports.manage`). */
export function SquadDialog({
  team,
  onNotice,
}: {
  readonly team: SportTeam;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const online = useOnline();
  const canManage = useM65Permission("m65.sports.manage");
  const [open, setOpen] = useState(false);
  if (!canManage) return null;

  return (
    <Modal
      open={open}
      onOpenChange={setOpen}
      trigger={
        <Button variant="secondary" size="sm" className="min-h-11" disabled={!online}>
          {t("m65.squad.open")}
        </Button>
      }
      title={t("m65.squad.title")}
      description={t("m65.squad.description")}
    >
      {open && (
        <SquadForm
          team={team}
          onClose={() => setOpen(false)}
          onSuccess={() => onNotice("m65.squad.updated")}
        />
      )}
    </Modal>
  );
}
