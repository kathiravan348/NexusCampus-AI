import { LEAVE_DAYS_MAX, LeaveRequestInputSchema } from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import { useAskForLeave, useLeaveRequests, useMe, useWithdrawLeave } from "@nexus/services";
import { Button, EmptyState, Input, Textarea } from "@nexus/ui-core";
import { useState } from "react";
import {
  ActionResult,
  ConfirmButton,
  useOnlineAction,
  type OnlineAction,
} from "../../app/OnlineAction";
import { LeaveList } from "../m17/LeaveList";

const EMPTY = { from: "", to: "", reason: "" };

function AskForLeave({
  learnerId,
  action,
}: {
  readonly learnerId: string;
  readonly action: OnlineAction;
}) {
  const t = useText();
  const ask = useAskForLeave();
  const [form, setForm] = useState(EMPTY);
  const change = (fields: Partial<typeof EMPTY>) => setForm({ ...form, ...fields });
  // One day is the usual case: the last day follows the first until it is chosen.
  const parsed = LeaveRequestInputSchema.safeParse({
    learnerId,
    ...form,
    to: form.to || form.from,
  });
  return (
    <ConfirmButton
      action={action}
      label={t("m17.leave.ask")}
      confirmLabel={t("m17.leave.send")}
      title={t("m17.leave.ask")}
      description={t("m17.leave.askHelp", { max: LEAVE_DAYS_MAX })}
      ready={parsed.success}
      keepOnFailure
      onOpen={() => setForm(EMPTY)}
      onConfirm={() => action.run(async () => ask.mutateAsync(parsed.data!), "m17.leave.sent")}
    >
      <Input
        type="date"
        required
        className="min-h-11"
        label={t("m17.leave.from")}
        value={form.from}
        onChange={(event) => change({ from: event.target.value })}
      />
      <Input
        type="date"
        className="min-h-11"
        label={t("m17.leave.to")}
        min={form.from}
        value={form.to || form.from}
        onChange={(event) => change({ to: event.target.value })}
      />
      <Textarea
        required
        label={t("m17.leave.reason")}
        description={t("m17.leave.reasonHelp")}
        maxLength={500}
        value={form.reason}
        onChange={(event) => change({ reason: event.target.value })}
      />
      {action.result?.ok === false && <ActionResult action={action} />}
    </ConfirmButton>
  );
}

function Requests({
  learnerId,
  action,
}: {
  readonly learnerId: string;
  readonly action: OnlineAction;
}) {
  const t = useText();
  const me = useMe();
  const requests = useLeaveRequests();
  const withdraw = useWithdrawLeave();
  if (requests.isError && !requests.data) {
    return <EmptyState tone="error" title={t("common.error")} />;
  }
  if (!requests.data) return <p role="status">{t("common.loading")}</p>;
  const rows = requests.data.items
    .filter((row) => row.learnerId === learnerId)
    .sort((a, b) => b.from.localeCompare(a.from));
  if (rows.length === 0) {
    return <p className="text-body-sm text-text-secondary">{t("m17.leave.none")}</p>;
  }
  return (
    <LeaveList
      rows={rows}
      actions={(row) =>
        row.status === "pending" &&
        row.requestedByPersonId === me.data?.person.id && (
          <ConfirmButton
            action={action}
            label={t("m17.leave.withdraw")}
            title={t("m17.leave.withdraw")}
            description={t("m17.leave.withdrawHelp")}
            onConfirm={() => action.run(() => withdraw.mutateAsync(row.id), "m17.leave.withdrawn")}
          />
        )
      }
    />
  );
}

/** A family asks for leave for this child and follows the answer (NEX-884, D345). */
export function ChildLeave({
  learnerId,
  mayAsk,
}: {
  readonly learnerId: string;
  readonly mayAsk: boolean;
}) {
  const t = useText();
  const action = useOnlineAction();
  const [open, setOpen] = useState(false);
  return (
    <section aria-labelledby="child-leave" className="space-y-3">
      <h2 id="child-leave" className="text-section-title font-semibold text-text-primary">
        {t("m17.leave.title")}
      </h2>
      <div className="flex flex-wrap gap-2">
        {mayAsk && <AskForLeave learnerId={learnerId} action={action} />}
        <Button
          variant="secondary"
          size="sm"
          className="min-h-11"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          {t(open ? "m17.leave.hide" : "m17.leave.show")}
        </Button>
      </div>
      <ActionResult action={action} />
      {open && <Requests learnerId={learnerId} action={action} />}
    </section>
  );
}
