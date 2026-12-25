import {
  JourneyPlanCheckpointKindSchema,
  JourneyPlanInputSchema,
  type JourneyPlanCheckpointKind,
  type JourneyView,
} from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useSaveJourneyPlan } from "@nexus/services";
import { Button, Input, Modal, Select } from "@nexus/ui-core";
import { useState, type FormEvent } from "react";
import { useOnline } from "../../app/RouteGuard";
import { isoToLocalInput, m66ErrorKey, parseLocalIso } from "./actionError";

interface CheckpointDraft {
  id: string;
  kind: JourneyPlanCheckpointKind;
  name: string;
  place: string;
  plannedAt: string;
}
interface HelperDraft {
  id: string;
  name: string;
  roleLabel: string;
}
function initialCheckpoints(view: JourneyView): CheckpointDraft[] {
  const planCps = view.checkpoints.filter((cp) => !cp.kind.endsWith("_check"));
  return planCps.length > 0
    ? planCps.map((cp) => ({
        id: cp.id,
        kind: cp.kind as JourneyPlanCheckpointKind,
        name: cp.name,
        place: cp.place,
        plannedAt: cp.plannedAt ? isoToLocalInput(cp.plannedAt) : "",
      }))
    : [
        { id: "draft-dep", kind: "departure", name: "", place: "", plannedAt: "" },
        { id: "draft-ret", kind: "return", name: "", place: "", plannedAt: "" },
      ];
}
const initialHelpers = (view: JourneyView): HelperDraft[] =>
  view.participants
    .filter((p) => p.kind === "helper")
    .map((p) => ({ id: p.refId, name: p.name, roleLabel: p.roleLabel ?? "" }));

export function JourneyPlanDialog({
  view,
  onNotice,
}: {
  readonly view: JourneyView;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const online = useOnline();
  const savePlan = useSaveJourneyPlan(view.tripId);
  const [open, setOpen] = useState(false);
  const [checkpoints, setCheckpoints] = useState<CheckpointDraft[]>(() => initialCheckpoints(view));
  const [helpers, setHelpers] = useState<HelperDraft[]>(() => initialHelpers(view));
  const [error, setError] = useState<MessageKey | null>(null);

  if (!view.canPlan || view.planLocked) return null;

  const kindOptions = JourneyPlanCheckpointKindSchema.options.map((value) => ({
    value,
    label: t(`m66.journey.kind.${value}`),
  }));

  function handleOpen(next: boolean) {
    setOpen(next);
    if (next) {
      setCheckpoints(initialCheckpoints(view));
      setHelpers(initialHelpers(view));
      setError(null);
    }
  }

  const updateCp = (index: number, patch: Partial<CheckpointDraft>) =>
    setCheckpoints((prev) => prev.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  const updateHelper = (index: number, patch: Partial<HelperDraft>) =>
    setHelpers((prev) => prev.map((row, i) => (i === index ? { ...row, ...patch } : row)));

  function moveCheckpoint(index: number, delta: -1 | 1) {
    const target = index + delta;
    if (target < 0 || target >= checkpoints.length) return;
    setCheckpoints((prev) => {
      const next = [...prev];
      [next[index], next[target]] = [next[target]!, next[index]!];
      return next;
    });
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsed = JourneyPlanInputSchema.safeParse({
      tripVersion: view.tripVersion,
      checkpoints: checkpoints.map((cp) => ({
        kind: cp.kind,
        name: cp.name.trim(),
        place: cp.place.trim(),
        plannedAt: cp.plannedAt.trim() ? parseLocalIso(cp.plannedAt) : null,
      })),
      helpers: helpers.map((h) => ({ name: h.name.trim(), roleLabel: h.roleLabel.trim() })),
    });
    if (!parsed.success) {
      setError("m66.action.invalid");
      return;
    }
    setError(null);
    try {
      await savePlan.mutateAsync(parsed.data);
      setOpen(false);
      onNotice("m66.journey.planSaved");
    } catch (err) {
      setError(m66ErrorKey(err));
    }
  }

  const addCheckpoint = () =>
    setCheckpoints((prev) => [
      ...prev,
      { id: `cp-${Date.now()}-${prev.length}`, kind: "stop", name: "", place: "", plannedAt: "" },
    ]);
  const addHelper = () =>
    setHelpers((prev) => [
      ...prev,
      { id: `helper-${Date.now()}-${prev.length}`, name: "", roleLabel: "" },
    ]);

  return (
    <Modal
      open={open}
      onOpenChange={handleOpen}
      trigger={
        <Button type="button" variant="secondary" size="sm" className="min-h-11" disabled={!online}>
          {t("m66.journey.planButton")}
        </Button>
      }
      title={t("m66.journey.planTitle")}
    >
      <form noValidate onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h5 className="font-medium text-text-primary">{t("m66.journey.checkpointsLabel")}</h5>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              className="min-h-11"
              onClick={addCheckpoint}
            >
              {t("m66.journey.addCheckpoint")}
            </Button>
          </div>
          {checkpoints.map((cp, index) => (
            <div key={cp.id} className="space-y-2 rounded-md border border-border-default p-2.5">
              <div className="grid gap-2 sm:grid-cols-2">
                <Select
                  label={t("m66.journey.field.kind")}
                  options={kindOptions}
                  value={cp.kind}
                  className="min-h-11"
                  onChange={(e) =>
                    updateCp(index, { kind: e.target.value as JourneyPlanCheckpointKind })
                  }
                />
                <Input
                  label={t("m66.journey.field.name")}
                  value={cp.name}
                  required
                  className="min-h-11"
                  onChange={(e) => updateCp(index, { name: e.target.value })}
                />
                <Input
                  label={t("m66.journey.field.place")}
                  value={cp.place}
                  required
                  className="min-h-11"
                  onChange={(e) => updateCp(index, { place: e.target.value })}
                />
                <Input
                  label={t("m66.journey.field.plannedAt")}
                  type="datetime-local"
                  value={cp.plannedAt}
                  className="min-h-11"
                  onChange={(e) => updateCp(index, { plannedAt: e.target.value })}
                />
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  className="min-h-11"
                  disabled={index === 0}
                  onClick={() => moveCheckpoint(index, -1)}
                >
                  {t("m66.journey.moveUp")}
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  className="min-h-11"
                  disabled={index === checkpoints.length - 1}
                  onClick={() => moveCheckpoint(index, 1)}
                >
                  {t("m66.journey.moveDown")}
                </Button>
                {checkpoints.length > 1 && (
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    className="min-h-11"
                    onClick={() => setCheckpoints((prev) => prev.filter((_, i) => i !== index))}
                  >
                    {t("m66.journey.removeCheckpoint")}
                  </Button>
                )}
              </div>
            </div>
          ))}
        </div>

        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h5 className="font-medium text-text-primary">{t("m66.journey.helpersLabel")}</h5>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              className="min-h-11"
              onClick={addHelper}
            >
              {t("m66.journey.addHelper")}
            </Button>
          </div>
          {helpers.map((helper, index) => (
            <div
              key={helper.id}
              className="grid gap-2 rounded-md border border-border-default p-2.5 sm:grid-cols-2"
            >
              <Input
                label={t("m66.journey.field.helperName")}
                value={helper.name}
                required
                className="min-h-11"
                onChange={(e) => updateHelper(index, { name: e.target.value })}
              />
              <Input
                label={t("m66.journey.field.helperRole")}
                value={helper.roleLabel}
                required
                className="min-h-11"
                onChange={(e) => updateHelper(index, { roleLabel: e.target.value })}
              />
              <div className="sm:col-span-2">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  className="min-h-11"
                  onClick={() => setHelpers((prev) => prev.filter((_, i) => i !== index))}
                >
                  {t("m66.journey.removeHelper")}
                </Button>
              </div>
            </div>
          ))}
        </div>

        {error && (
          <p role="alert" className="text-body-sm text-danger-text">
            {t(error)}
          </p>
        )}
        <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
          <Button
            type="button"
            variant="secondary"
            className="min-h-11"
            disabled={savePlan.isPending}
            onClick={() => setOpen(false)}
          >
            {t("common.cancel")}
          </Button>
          <Button
            type="submit"
            variant="primary"
            className="min-h-11"
            disabled={savePlan.isPending}
          >
            {savePlan.isPending ? t("m66.action.saving") : t("common.save")}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
