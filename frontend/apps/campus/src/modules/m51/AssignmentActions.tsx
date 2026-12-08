import type { CoverAssignment } from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useCancelCover, useNotifyCover } from "@nexus/services";
import { Button, Modal } from "@nexus/ui-core";
import { useRef, useState } from "react";
import { useOnline } from "../../app/RouteGuard";
import { m51ErrorKey } from "./actionError";

type Props = {
  readonly assignment: CoverAssignment;
} & (
  | { readonly mode: "manager" }
  | {
      readonly mode: "own";
      readonly queued: boolean;
      readonly doneReady: boolean;
      readonly markDone: (id: string) => Promise<{ readonly queued: boolean }>;
    }
);

export function AssignmentActions(props: Props) {
  const { assignment, mode } = props;
  const t = useText();
  const online = useOnline();
  const notify = useNotifyCover();
  const cancel = useCancelCover();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const [justQueued, setJustQueued] = useState(false);
  const [errorKey, setErrorKey] = useState<MessageKey | null>(null);
  const assigned = assignment.status === "assigned";
  const queued = mode === "own" && (props.queued || (justQueued && !online));

  async function run(action: "notify" | "cancel" | "done") {
    if (inFlight.current || !assigned) return;
    if (action === "done") {
      if (props.mode !== "own" || queued || !props.doneReady) return;
    } else if (props.mode !== "manager" || !online || navigator.onLine === false) {
      setErrorKey("m51.action.offline");
      return;
    }

    inFlight.current = true;
    setBusy(true);
    setErrorKey(null);
    try {
      if (action === "done" && props.mode === "own") {
        const result = await props.markDone(assignment.id);
        setJustQueued(result.queued);
      } else if (action === "notify") {
        await notify.mutateAsync({ coverAssignmentId: assignment.id });
      } else if (action === "cancel") {
        await cancel.mutateAsync({ coverAssignmentId: assignment.id });
        setConfirming(false);
      }
    } catch (error) {
      setErrorKey(
        m51ErrorKey(
          error,
          action === "notify" ? "m51.assignment.alreadyNotified" : undefined,
          action === "done",
        ),
      );
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  if (!assigned) return null;

  const error = errorKey && (
    <p role="alert" className="text-body-sm text-danger-text">
      {t(errorKey)}
    </p>
  );

  return mode === "own" ? (
    <div className="space-y-2">
      <Button
        className="min-h-11"
        disabled={busy || queued || !props.doneReady}
        onClick={() => void run("done")}
      >
        {t("m51.assignment.markDone")}
      </Button>
      {queued && (
        <p role="status" className="text-body-sm text-text-secondary">
          {t("m51.assignment.queued")}
        </p>
      )}
      {error}
    </div>
  ) : (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        {assignment.notifiedAt === null && (
          <Button
            variant="secondary"
            className="min-h-11"
            disabled={!online || busy}
            onClick={() => void run("notify")}
          >
            {t("m51.assignment.notify")}
          </Button>
        )}
        <Modal
          open={confirming}
          onOpenChange={(open) => {
            if (!busy) {
              setConfirming(open);
              setErrorKey(null);
            }
          }}
          trigger={
            <Button variant="secondary" className="min-h-11" disabled={!online || busy}>
              {t("m51.assignment.cancel")}
            </Button>
          }
          title={t("m51.assignment.cancel")}
          description={t("m51.assignment.cancelConfirm")}
        >
          <div className="space-y-3">
            {!online && <p className="text-body-sm">{t("m51.action.offline")}</p>}
            {error}
            <div className="flex flex-wrap gap-2">
              <Button
                variant="secondary"
                className="min-h-11"
                disabled={busy}
                onClick={() => setConfirming(false)}
              >
                {t("common.back")}
              </Button>
              <Button
                className="min-h-11"
                disabled={!online || busy}
                onClick={() => void run("cancel")}
              >
                {t("m51.action.confirm")}
              </Button>
            </div>
          </div>
        </Modal>
      </div>
      {!online && <p className="text-body-sm text-text-secondary">{t("m51.action.offline")}</p>}
      {!confirming && error}
    </div>
  );
}
