import type { CvScreeningDecision } from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useDecideCvScreening } from "@nexus/services";
import { Button, Modal } from "@nexus/ui-core";
import { useState } from "react";
import { useOnline } from "../../app/RouteGuard";
import { m47ErrorKey, useM47Permission } from "./actionError";

export const DECISION_TONE = {
  pending: "warning",
  accepted: "success",
  overridden: "info",
} as const;

type FinalDecision = Exclude<CvScreeningDecision, "pending">;

function DecisionModal({
  suggestionId,
  choice,
  onNotice,
}: {
  readonly suggestionId: string;
  readonly choice: FinalDecision;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const online = useOnline();
  const decide = useDecideCvScreening();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<MessageKey | null>(null);

  const isAccept = choice === "accepted";

  async function handleConfirm() {
    if (!online) {
      setError("m47.action.offline");
      return;
    }
    setError(null);
    try {
      await decide.mutateAsync({ suggestionId, input: { decision: choice } });
      setOpen(false);
      onNotice(isAccept ? "m47.screening.accepted" : "m47.screening.overridden");
    } catch (err) {
      setError(m47ErrorKey(err, "m47.screening.conflict"));
    }
  }

  return (
    <Modal
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setError(null);
      }}
      trigger={
        <Button
          variant={isAccept ? "primary" : "secondary"}
          className="min-h-11"
          disabled={!online}
        >
          {t(isAccept ? "m47.screening.accept" : "m47.screening.override")}
        </Button>
      }
      title={t(isAccept ? "m47.screening.acceptTitle" : "m47.screening.overrideTitle")}
      description={t(isAccept ? "m47.screening.acceptConfirm" : "m47.screening.overrideConfirm")}
    >
      <div className="space-y-4">
        {!online && <p className="text-body-sm text-text-secondary">{t("m47.action.offline")}</p>}
        {error && (
          <p role="alert" className="text-body-sm text-danger-text">
            {t(error)}
          </p>
        )}
        <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
          <Button
            variant="secondary"
            className="min-h-11"
            disabled={decide.isPending}
            onClick={() => setOpen(false)}
          >
            {t("common.cancel")}
          </Button>
          <Button
            variant="primary"
            className="min-h-11"
            disabled={!online || decide.isPending}
            onClick={() => void handleConfirm()}
          >
            {decide.isPending
              ? t("m47.action.saving")
              : t(isAccept ? "m47.screening.accept" : "m47.screening.override")}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

export interface ScreeningDecisionProps {
  readonly suggestionId: string;
  readonly decision: CvScreeningDecision;
  readonly onNotice: (key: MessageKey) => void;
}

/**
 * Human Accept / Override controls on a pending AI CV screening suggestion (A-4, D163).
 * Never changes the applicant's stage. Hidden once decided or without `m47.screening.decide`.
 */
export function ScreeningDecision({ suggestionId, decision, onNotice }: ScreeningDecisionProps) {
  const t = useText();
  const online = useOnline();
  const canDecide = useM47Permission("m47.screening.decide");

  if (!canDecide || decision !== "pending") return null;

  return (
    <div className="space-y-2 pt-1">
      <div className="flex flex-wrap items-center gap-2">
        <DecisionModal suggestionId={suggestionId} choice="accepted" onNotice={onNotice} />
        <DecisionModal suggestionId={suggestionId} choice="overridden" onNotice={onNotice} />
      </div>
      {!online && <p className="text-body-sm text-text-secondary">{t("m47.action.offline")}</p>}
    </div>
  );
}
