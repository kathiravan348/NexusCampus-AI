import type { LearnerLeaveDecision, LeaveRequest } from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import { useDecideLearnerLeave, useLeaveRequests, useNamesOfLearners } from "@nexus/services";
import { Button, EmptyState } from "@nexus/ui-core";
import { useState } from "react";
import {
  ActionResult,
  ConfirmButton,
  useOnlineAction,
  type OnlineAction,
} from "../../app/OnlineAction";
import { LeaveList } from "./LeaveList";

const CHOICES = [
  ["approved", "m17.leave.approve"],
  ["rejected", "m17.leave.reject"],
] as const;

function Requests({ action }: { readonly action: OnlineAction }) {
  const t = useText();
  const waiting = useLeaveRequests(true);
  const answered = useLeaveRequests(false);
  const names = useNamesOfLearners(
    [waiting, answered].flatMap((q) => (q.data?.items ?? []).map((row) => row.learnerId)),
  ).names;
  const decide = useDecideLearnerLeave();
  const nameOf = (id: string) => names.get(id) ?? t("m25.child.fallback");

  if ((waiting.isError && !waiting.data) || (answered.isError && !answered.data)) {
    return <EmptyState tone="error" title={t("common.error")} />;
  }
  if (!waiting.data || !answered.data) return <p role="status">{t("common.loading")}</p>;

  const buttons = (row: LeaveRequest) => (
    <div className="flex flex-wrap gap-2">
      {CHOICES.map(
        ([decision, label]: readonly [
          LearnerLeaveDecision["decision"],
          (typeof CHOICES)[number][1],
        ]) => (
          <ConfirmButton
            key={decision}
            action={action}
            label={t(label)}
            title={`${t(label)}: ${nameOf(row.learnerId)}`}
            description={t("m17.leave.decideHelp")}
            danger={decision === "rejected"}
            onConfirm={() =>
              action.run(() => decide.mutateAsync({ id: row.id, decision }), "m17.leave.decided")
            }
          />
        ),
      )}
    </div>
  );

  return (
    <div className="space-y-4">
      <h3 className="text-body font-semibold text-text-primary">{t("m17.leave.waiting")}</h3>
      {waiting.data.items.length === 0 ? (
        <p className="text-body-sm text-text-secondary">{t("m17.leave.nothingWaiting")}</p>
      ) : (
        <LeaveList rows={waiting.data.items} nameOf={nameOf} actions={buttons} />
      )}
      {answered.data.items.length > 0 && (
        <>
          <h3 className="text-body font-semibold text-text-primary">{t("m17.leave.answered")}</h3>
          <LeaveList rows={answered.data.items} nameOf={nameOf} />
        </>
      )}
    </div>
  );
}

/** Staff decide learner leave here. Reasons are personal, so they are read only when the list is opened. */
export function LeaveDecisions() {
  const t = useText();
  const action = useOnlineAction();
  const [open, setOpen] = useState(false);
  return (
    <section aria-labelledby="leave-decisions" className="space-y-3">
      <h2 id="leave-decisions" className="text-section-title font-semibold text-text-primary">
        {t("m17.leave.title")}
      </h2>
      <Button
        variant="secondary"
        className="min-h-11"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {t(open ? "m17.leave.hide" : "m17.leave.show")}
      </Button>
      <ActionResult action={action} />
      {open && <Requests action={action} />}
    </section>
  );
}
