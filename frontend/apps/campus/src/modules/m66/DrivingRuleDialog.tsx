import type { TripTravelView } from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useSaveDrivingRule } from "@nexus/services";
import { Button, Input, Modal } from "@nexus/ui-core";
import { useState, type FormEvent } from "react";
import { useOnline } from "../../app/RouteGuard";
import { m66ErrorKey } from "./actionError";

/**
 * Dialog for institution managers to enter a verified local driving-hours rule with its source
 * (NEX-835, D333 (5)). No built-in defaults are shipped; fields start empty until entered.
 */
export function DrivingRuleDialog({
  view,
  onNotice,
}: {
  readonly view: TripTravelView;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const online = useOnline();
  const save = useSaveDrivingRule(view.tripId);
  const [open, setOpen] = useState(false);
  const [maxDrive, setMaxDrive] = useState("");
  const [minBreak, setMinBreak] = useState("");
  const [maxDaily, setMaxDaily] = useState("");
  const [source, setSource] = useState("");
  const [error, setError] = useState<MessageKey | null>(null);

  if (!view.canEditRule) return null;

  function openDialog() {
    setMaxDrive(view.drivingRule ? String(view.drivingRule.maxDriveMinutes) : "");
    setMinBreak(view.drivingRule ? String(view.drivingRule.minBreakMinutes) : "");
    setMaxDaily(view.drivingRule ? String(view.drivingRule.maxDailyDriveMinutes) : "");
    setSource(view.drivingRule?.source ?? "");
    setError(null);
    setOpen(true);
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    const d = Number(maxDrive);
    const b = Number(minBreak);
    const day = Number(maxDaily);
    if (
      !Number.isInteger(d) ||
      !Number.isInteger(b) ||
      !Number.isInteger(day) ||
      d < 30 ||
      d > 720 ||
      b < 5 ||
      b > 240 ||
      day < d ||
      day > 1440 ||
      !source.trim()
    ) {
      setError("m66.travel.ruleInvalid");
      return;
    }
    setError(null);
    try {
      await save.mutateAsync({
        maxDriveMinutes: d,
        minBreakMinutes: b,
        maxDailyDriveMinutes: day,
        source: source.trim(),
      });
      setOpen(false);
      onNotice("m66.travel.ruleSaved");
    } catch (err) {
      setError(m66ErrorKey(err));
    }
  }

  return (
    <>
      <Button
        type="button"
        variant="secondary"
        size="sm"
        className="min-h-11"
        disabled={!online}
        onClick={openDialog}
      >
        {view.drivingRule ? t("m66.travel.editRule") : t("m66.travel.setRule")}
      </Button>
      <Modal open={open} onOpenChange={setOpen} title={t("m66.travel.ruleDialogTitle")} size="md">
        <form onSubmit={(e) => void submit(e)} className="space-y-3">
          {error && (
            <p role="alert" className="text-body-sm text-danger-text">
              {t(error)}
            </p>
          )}
          <Input
            type="number"
            min={30}
            max={720}
            label={t("m66.travel.maxDriveLabel")}
            value={maxDrive}
            onChange={(e) => setMaxDrive(e.target.value)}
          />
          <Input
            type="number"
            min={5}
            max={240}
            label={t("m66.travel.minBreakLabel")}
            value={minBreak}
            onChange={(e) => setMinBreak(e.target.value)}
          />
          <Input
            type="number"
            min={60}
            max={1440}
            label={t("m66.travel.maxDailyLabel")}
            value={maxDaily}
            onChange={(e) => setMaxDaily(e.target.value)}
          />
          <Input
            label={t("m66.travel.sourceLabel")}
            value={source}
            onChange={(e) => setSource(e.target.value)}
          />
          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="secondary"
              className="min-h-11"
              onClick={() => setOpen(false)}
            >
              {t("common.cancel")}
            </Button>
            <Button type="submit" className="min-h-11" disabled={save.isPending}>
              {t("common.save")}
            </Button>
          </div>
        </form>
      </Modal>
    </>
  );
}
