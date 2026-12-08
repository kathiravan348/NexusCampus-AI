import {
  StaffGoalInputSchema,
  type AppraisalCycle,
  type StaffGoal,
  type StaffGoalStatusInput,
} from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useAppraisalReviews, useCreateStaffGoal, useSetStaffGoalStatus } from "@nexus/services";
import { Button, Input, Modal, Select } from "@nexus/ui-core";
import { useRef, useState, type FormEvent } from "react";
import { readFailed } from "../m35/MasteryList";
import { camel } from "../m38/SupportPlanList";
import { textFieldError, useM50Action, type AppraisalNotice } from "./actionError";

interface AddGoalProps {
  readonly employmentId: string | null;
  readonly goals: readonly StaffGoal[];
  readonly cycles: readonly AppraisalCycle[];
  readonly onNotice: AppraisalNotice;
}

export function AddGoal({ employmentId, ...props }: AddGoalProps) {
  if (employmentId) {
    return <GoalForm key={employmentId} {...props} employments={[{ id: employmentId }]} />;
  }
  return <OwnGoalForm {...props} />;
}

function OwnGoalForm({ goals, cycles, onNotice }: Omit<AddGoalProps, "employmentId">) {
  const t = useText();
  const reviews = useAppraisalReviews();
  const ownReviews = readFailed(reviews) ? [] : (reviews.data?.items ?? []);
  const ids = [...new Set([...goals, ...ownReviews].map((row) => row.staffEmploymentId))].sort();
  if (ids.length === 0) {
    return reviews.data && !readFailed(reviews) ? (
      <p className="text-body-sm text-text-secondary">{t("m50.goals.addAfterSetup")}</p>
    ) : null;
  }

  const context = (id: string) => {
    const goal = goals.find((row) => row.staffEmploymentId === id);
    const review = ownReviews.find((row) => row.staffEmploymentId === id);
    return goal?.title ?? cycles.find((cycle) => cycle.id === review?.appraisalCycleId)?.name;
  };
  const employments = ids.map((id) => ({ id, context: context(id) }));
  return <GoalForm employments={employments} cycles={cycles} onNotice={onNotice} />;
}

function GoalForm({
  employments,
  cycles,
  onNotice,
}: {
  readonly employments: readonly { id: string; context?: string | undefined }[];
  readonly cycles: readonly AppraisalCycle[];
  readonly onNotice: AppraisalNotice;
}) {
  const t = useText();
  const create = useCreateStaffGoal();
  const action = useM50Action(onNotice);
  const [open, setOpen] = useState(false);
  const [titleError, setTitleError] = useState<MessageKey>();
  const trigger = useRef<HTMLButtonElement>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (create.isPending) return;
    const fields = new FormData(event.currentTarget);
    const title = String(fields.get("title") ?? "").trim();
    const error = textFieldError(title, 200);
    setTitleError(error);
    action.setError(null);
    if (error) return;

    const input = StaffGoalInputSchema.safeParse({
      staffEmploymentId: fields.get("employment") ?? employments[0]?.id,
      title,
      dueOn: fields.get("dueOn") || null,
      appraisalCycleId: fields.get("cycle") || null,
    });
    if (!input.success) {
      action.setError("m50.action.invalid");
      return;
    }
    if (await action.run(() => create.mutateAsync(input.data), "m50.goalAction.added")) {
      setOpen(false);
      trigger.current?.focus();
    }
  }

  return (
    <div className="space-y-2">
      <Button
        ref={trigger}
        variant="secondary"
        className="min-h-11"
        disabled={create.isPending}
        aria-expanded={open}
        onClick={() => {
          setTitleError(undefined);
          action.setError(null);
          setOpen(!open);
        }}
      >
        {t("m50.goalAction.add")}
      </Button>
      {!action.online && (
        <p className="text-body-sm text-text-secondary">{t("m50.action.offline")}</p>
      )}
      {open && (
        <form
          noValidate
          className="space-y-3 rounded-lg border border-border-default p-4"
          onSubmit={(event) => void submit(event)}
        >
          {employments.length > 1 && (
            <Select
              name="employment"
              label={t("m50.goalAction.employment")}
              className="min-h-11"
              options={employments.map(({ id, context }, index) => ({
                value: id,
                label: context
                  ? `${t("m50.goalAction.employmentNumber", { number: index + 1 })} — ${context}`
                  : t("m50.goalAction.employmentNumber", { number: index + 1 }),
              }))}
            />
          )}
          <Input
            name="title"
            label={t("m50.goalAction.title")}
            required
            className="min-h-11"
            onChange={() => setTitleError(undefined)}
            {...(titleError ? { error: t(titleError, { max: 200 }) } : {})}
          />
          <Input name="dueOn" type="date" label={t("m50.goalAction.due")} className="min-h-11" />
          <Select
            name="cycle"
            label={t("m50.goalAction.cycle")}
            className="min-h-11"
            options={[
              { value: "", label: t("m50.goalAction.noCycle") },
              ...cycles
                .filter((cycle) => cycle.status === "open")
                .map((cycle) => ({ value: cycle.id, label: cycle.name })),
            ]}
          />
          {action.error && (
            <p role="alert" className="text-body-sm text-danger-text">
              {t(action.error)}
            </p>
          )}
          <Button type="submit" className="min-h-11" disabled={!action.online || create.isPending}>
            {t(create.isPending ? "m50.action.saving" : "common.save")}
          </Button>
        </form>
      )}
    </div>
  );
}

const goalTransitions = {
  draft: ["agreed", "dropped"],
  agreed: ["achieved", "partly_achieved", "not_achieved", "dropped"],
} as const;

export function GoalActions({
  goal,
  onNotice,
}: {
  readonly goal: StaffGoal;
  readonly onNotice: AppraisalNotice;
}) {
  const t = useText();
  const change = useSetStaffGoalStatus();
  const action = useM50Action(onNotice);
  const feedback = action.online ? action.error : "m50.action.offline";
  const [confirm, setConfirm] = useState(false);
  const fallback = useRef<HTMLDivElement>(null);
  const statuses =
    goal.status === "draft" || goal.status === "agreed" ? goalTransitions[goal.status] : [];

  async function setStatus(status: StaffGoalStatusInput["status"]) {
    const saved = await action.run(
      () => change.mutateAsync({ goalId: goal.id, input: { status } }),
      status === "dropped" ? "m50.goalAction.dropped" : "m50.goalAction.updated",
    );
    if (saved && status === "dropped") {
      setConfirm(false);
      requestAnimationFrame(() => fallback.current?.closest("li")?.focus());
    }
  }

  return (
    <div ref={fallback}>
      {statuses.length > 0 && (
        <div className="space-y-2">
          <div className="flex flex-wrap gap-2">
            {statuses.map((status) =>
              status === "dropped" ? (
                <Modal
                  key={status}
                  open={confirm}
                  onOpenChange={(open) => {
                    setConfirm(open);
                    action.setError(null);
                  }}
                  title={t("m50.goalAction.dropTitle")}
                  description={t("m50.goalAction.dropConfirm")}
                  trigger={
                    <Button
                      variant="secondary"
                      className="min-h-11"
                      disabled={!action.online || change.isPending}
                    >
                      {t("m50.goalAction.droppedButton")}
                    </Button>
                  }
                >
                  {feedback && (
                    <p role="alert" className="text-body-sm text-danger-text">
                      {t(feedback)}
                    </p>
                  )}
                  <div className="flex flex-wrap gap-2 pt-3 sm:justify-end">
                    <Button
                      variant="secondary"
                      className="min-h-11"
                      disabled={change.isPending}
                      onClick={() => {
                        setConfirm(false);
                        action.setError(null);
                      }}
                    >
                      {t("common.cancel")}
                    </Button>
                    <Button
                      variant="danger"
                      className="min-h-11"
                      disabled={!action.online || change.isPending}
                      onClick={() => void setStatus(status)}
                    >
                      {t(change.isPending ? "m50.action.saving" : "m50.goalAction.droppedButton")}
                    </Button>
                  </div>
                </Modal>
              ) : (
                <Button
                  key={status}
                  variant="secondary"
                  className="min-h-11"
                  disabled={!action.online || change.isPending}
                  onClick={() => void setStatus(status)}
                >
                  {t(`m50.goalAction.${camel(status)}Button`)}
                </Button>
              ),
            )}
          </div>
          {!confirm && action.error && (
            <p role="alert" className="text-body-sm text-danger-text">
              {t(action.error)}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
