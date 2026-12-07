import { useText, type MessageKey } from "@nexus/i18n";
import { useCompleteOnboardingTask } from "@nexus/services";
import { Button } from "@nexus/ui-core";
import { useState } from "react";
import { useOnline } from "../../app/RouteGuard";
import { m47ErrorKey, useM47Permission } from "./actionError";

export interface OnboardingTaskDoneProps {
  readonly taskId: string;
  readonly doneAt: string | null;
  readonly describedBy?: string;
  readonly onNotice: (key: MessageKey) => void;
}

/**
 * Online-only control to mark an open onboarding task done. Hidden once completed or without
 * `m47.staff.manage` (D163).
 */
export function OnboardingTaskDone({
  taskId,
  doneAt,
  describedBy,
  onNotice,
}: OnboardingTaskDoneProps) {
  const t = useText();
  const online = useOnline();
  const canManage = useM47Permission("m47.staff.manage");
  const complete = useCompleteOnboardingTask();
  const [error, setError] = useState<MessageKey | null>(null);

  if (!canManage || doneAt !== null) return null;

  async function handleComplete() {
    if (!online) {
      setError("m47.action.offline");
      return;
    }
    setError(null);
    try {
      await complete.mutateAsync({ taskId });
      onNotice("m47.onboarding.markedDone");
    } catch (err) {
      setError(m47ErrorKey(err, "m47.onboarding.conflict"));
    }
  }

  return (
    <div className="space-y-1 shrink-0">
      <Button
        variant="secondary"
        className="min-h-11 shrink-0"
        disabled={!online || complete.isPending}
        {...(describedBy ? { "aria-describedby": describedBy } : {})}
        onClick={() => void handleComplete()}
      >
        {complete.isPending ? t("m47.action.saving") : t("m47.onboarding.markDone")}
      </Button>
      {!online && <p className="text-body-sm text-text-secondary">{t("m47.action.offline")}</p>}
      {error && (
        <p role="alert" className="text-body-sm text-danger-text">
          {t(error)}
        </p>
      )}
    </div>
  );
}
