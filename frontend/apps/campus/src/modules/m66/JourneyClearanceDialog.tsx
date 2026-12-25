import {
  JourneyClearanceInputSchema,
  type JourneyCheckpoint,
  type JourneyView,
} from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useRecordJourneyClearance, useThisDeviceId } from "@nexus/services";
import { Button, Input, Modal } from "@nexus/ui-core";
import { useState, type FormEvent } from "react";
import { m66ErrorKey } from "./actionError";

export function JourneyClearanceDialog({
  view,
  checkpoint,
  onNotice,
}: {
  readonly view: JourneyView;
  readonly checkpoint: JourneyCheckpoint;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const deviceId = useThisDeviceId();
  const clearMutation = useRecordJourneyClearance();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<MessageKey | null>(null);

  // Nobody departs after a night or morning check, so it has its own words.
  const words = checkpoint.kind.endsWith("_check") ? "m66.stays" : "m66.journey";
  const canAct =
    view.canRecord &&
    (view.tripStatus === "confirmed" || view.tripStatus === "running") &&
    !checkpoint.cleared;
  if (!canAct) return null;

  const missingPeople = checkpoint.people.filter((p) => p.status !== "present");
  const isFullCount = missingPeople.length === 0;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (deviceId === null) return;
    if (!isFullCount && !reason.trim()) {
      setError(`${words}.clearReasonRequired`);
      return;
    }
    const parsed = JourneyClearanceInputSchema.safeParse({
      tripId: view.tripId,
      tripVersion: view.tripVersion,
      checkpointId: checkpoint.id,
      clearedAt: new Date().toISOString(),
      exceptedPeople: isFullCount
        ? []
        : missingPeople.map((p) => ({ kind: p.kind, refId: p.refId })),
      reason: isFullCount ? null : reason.trim(),
      clientId: globalThis.crypto.randomUUID(),
      deviceId,
    });
    if (!parsed.success) {
      setError("m66.action.invalid");
      return;
    }
    setError(null);
    try {
      const outcome = await clearMutation.mutateAsync(parsed.data);
      setOpen(false);
      setReason("");
      onNotice(outcome.queued ? `${words}.clearQueued` : `${words}.clearSaved`);
    } catch (err) {
      setError(m66ErrorKey(err, { allowOffline: true }));
    }
  }

  return (
    <Modal
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) {
          setReason("");
          setError(null);
        }
      }}
      trigger={
        <Button
          type="button"
          variant="primary"
          size="sm"
          className="min-h-11"
          disabled={deviceId === null}
        >
          {t(`${words}.clearButton`)}
        </Button>
      }
      title={t(`${words}.clearTitle`)}
    >
      <form noValidate onSubmit={(e) => void handleSubmit(e)} className="space-y-3">
        {isFullCount ? (
          <p className="text-body-sm text-text-secondary">{t("m66.journey.clearFullNotice")}</p>
        ) : (
          <div className="space-y-2">
            <p className="text-body-sm font-medium text-danger-text">
              {t("m66.journey.clearMissingNotice", { count: missingPeople.length })}
            </p>
            <ul className="space-y-1 text-body-sm">
              {missingPeople.map((p) => (
                <li
                  key={`${p.kind}:${p.refId}`}
                  className="rounded-md border border-border-default px-2.5 py-1.5"
                >
                  {p.name} ({t(`m66.journey.personKind.${p.kind}`)})
                </li>
              ))}
            </ul>
            {view.isLeader ? (
              <Input
                label={t("m66.journey.clearReasonLabel")}
                value={reason}
                required
                className="min-h-11"
                onChange={(e) => setReason(e.target.value)}
              />
            ) : (
              <p className="text-body-sm text-text-secondary">{t(`${words}.clearLeaderOnly`)}</p>
            )}
          </div>
        )}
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
            disabled={clearMutation.isPending}
            onClick={() => setOpen(false)}
          >
            {t("common.cancel")}
          </Button>
          {(isFullCount || view.isLeader) && (
            <Button
              type="submit"
              variant="primary"
              className="min-h-11"
              disabled={clearMutation.isPending}
            >
              {clearMutation.isPending
                ? t("m66.action.saving")
                : isFullCount
                  ? t("m66.journey.clearFullSubmit")
                  : t("m66.journey.clearExceptionSubmit")}
            </Button>
          )}
        </div>
      </form>
    </Modal>
  );
}
