import {
  StatutoryReturnOutcomeInputSchema,
  StatutoryReturnRunInputSchema,
  StatutoryReturnSubmitInputSchema,
  type Institution,
  type StatutoryReturnPack,
  type StatutoryReturnRun,
} from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import {
  useRecordStatutoryReturnOutcome,
  useStartStatutoryReturnRun,
  useSubmitStatutoryReturnRun,
  useValidateStatutoryReturnRun,
} from "@nexus/services";
import { Button, Input, Modal, Select, Textarea } from "@nexus/ui-core";
import { useState, type FormEvent, type RefObject } from "react";
import { restoreM88Focus, useM88Action, useM88Dialog } from "./actionError";
import { M88DialogButtons } from "./LegalHoldAction";

const outcomeOptions = ["accepted", "rejected"] as const;

export function StartReturnAction({
  packs,
  institutions,
  online,
}: {
  readonly packs: readonly StatutoryReturnPack[];
  readonly institutions: readonly Institution[];
  readonly online: boolean;
}) {
  const t = useText();
  const start = useStartStatutoryReturnRun();
  const action = useM88Action(online);
  const [clientId, setClientId] = useState<string | null>(null);
  const [chosenInstitution, setChosenInstitution] = useState("");
  const [invalidPeriod, setInvalidPeriod] = useState(false);
  const institution = institutions.find((row) => row.id === chosenInstitution) ?? institutions[0];
  const available = institution
    ? packs.filter((pack) => pack.institutionTypes.includes(institution.type))
    : [];
  const disabled = !online || action.busy || available.length === 0;

  function changeOpen(open: boolean) {
    if (action.pending.current) return;
    action.clear();
    setInvalidPeriod(false);
    setChosenInstitution("");
    setClientId(open ? crypto.randomUUID() : null);
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!clientId || !institution || disabled || action.pending.current) return;
    const form = new FormData(event.currentTarget);
    const packId = form.get("packId");
    if (!available.some((pack) => pack.id === packId)) return;
    const input = StatutoryReturnRunInputSchema.safeParse({
      clientId,
      institutionId: institution.id,
      packId,
      periodLabel: form.get("period"),
    });
    if (!input.success) {
      setInvalidPeriod(true);
      event.currentTarget.querySelector("input")?.focus();
      return;
    }
    if (await action.run(() => start.mutateAsync(input.data), "m88.action.started")) {
      setClientId(null);
      start.reset();
    }
  }

  return (
    <div className="space-y-2">
      <Modal
        open={clientId !== null}
        onOpenChange={changeOpen}
        title={t("m88.run.start")}
        description={t("m88.run.startDescription")}
        trigger={
          <Button
            className="min-h-11"
            disabled={disabled}
            aria-describedby={online ? undefined : "m88-offline"}
          >
            {t("m88.run.start")}
          </Button>
        }
      >
        <form noValidate className="space-y-3" onSubmit={(event) => void save(event)}>
          <fieldset disabled={disabled} className="min-w-0 space-y-3">
            <Select
              label={t("m88.run.institution")}
              className="min-h-11"
              value={institution?.id ?? ""}
              options={institutions.map((row) => ({ value: row.id, label: row.name }))}
              onChange={(event) => setChosenInstitution(event.target.value)}
            />
            <Select
              key={institution?.id}
              label={t("m88.run.pack")}
              name="packId"
              className="min-h-11"
              options={available.map((pack) => ({ value: pack.id, label: pack.name }))}
            />
            <Input
              name="period"
              label={t("m88.run.period")}
              className="min-h-11"
              required
              maxLength={40}
              error={invalidPeriod ? t("m88.run.periodError") : undefined}
              onChange={() => setInvalidPeriod(false)}
            />
          </fieldset>
          {action.error && <p role="alert">{t(action.error)}</p>}
          <M88DialogButtons
            online={online}
            busy={action.busy}
            unavailable={available.length === 0}
            cancel={() => changeOpen(false)}
            create
          />
        </form>
      </Modal>
      <p role="status" className="empty:sr-only">
        {action.status && t(action.status)}
      </p>
    </div>
  );
}

export function ReturnActions({
  run,
  online,
  focusTarget,
}: {
  readonly run: StatutoryReturnRun;
  readonly online: boolean;
  readonly focusTarget: RefObject<HTMLElement>;
}) {
  const t = useText();
  const validate = useValidateStatutoryReturnRun();
  const submit = useSubmitStatutoryReturnRun();
  const recordOutcome = useRecordStatutoryReturnOutcome();
  const action = useM88Action(online);
  const { dialog, open, cancel, closeAfterSave } = useM88Dialog<"submission" | "outcome">(
    action,
    focusTarget,
  );
  const [outcome, setOutcome] = useState("accepted");
  const [invalid, setInvalid] = useState(false);

  const canValidate = run.status === "draft" || run.status === "needs_fixes";
  const nextDialog =
    run.status === "ready" ? "submission" : run.status === "submitted" ? "outcome" : null;
  const disabled = !online || action.busy;
  const offlineHint = online ? undefined : "m88-offline";
  const error = action.error && (
    <p role="alert" className="text-danger-text">
      {t(action.error)}
    </p>
  );

  async function validateRun(button: HTMLButtonElement) {
    if (!canValidate) return;
    const hadFocus = document.activeElement === button;
    if (
      (await action.run(() => validate.mutateAsync({ runId: run.id }), "m88.action.validated")) &&
      hadFocus
    ) {
      restoreM88Focus(button, focusTarget.current);
    }
  }

  async function finish(work: () => Promise<unknown>) {
    const success = dialog === "submission" ? "m88.action.submitted" : "m88.action.outcomeRecorded";
    if (!(await action.run(work, success))) return;
    submit.reset();
    recordOutcome.reset();
    closeAfterSave();
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!dialog || dialog !== nextDialog || disabled || action.pending.current) return;
    const form = new FormData(event.currentTarget);
    const runId = run.id;
    if (dialog === "submission") {
      const input = StatutoryReturnSubmitInputSchema.safeParse({
        authorityReference: String(form.get("reference") ?? "").trim() || null,
      });
      if (input.success) {
        return finish(() => submit.mutateAsync({ runId, input: input.data }));
      }
    } else {
      const input = StatutoryReturnOutcomeInputSchema.safeParse({
        outcome,
        rejectionNote:
          outcome === "rejected" ? String(form.get("note") ?? "").trim() || null : null,
      });
      if (input.success) {
        return finish(() => recordOutcome.mutateAsync({ runId, input: input.data }));
      }
    }
    setInvalid(true);
    event.currentTarget.querySelector(dialog === "submission" ? "input" : "textarea")?.focus();
  }

  return (
    <div className="space-y-2">
      {(canValidate || nextDialog) && (
        <Button
          className="min-h-11"
          disabled={disabled}
          aria-describedby={offlineHint}
          onClick={(event) => {
            if (!nextDialog) {
              void validateRun(event.currentTarget);
              return;
            }
            setInvalid(false);
            setOutcome("accepted");
            open(nextDialog, event.currentTarget);
          }}
        >
          {t(`m88.run.${nextDialog ?? "validate"}`)}
        </Button>
      )}
      <Modal
        open={dialog !== null}
        onOpenChange={(isOpen) => {
          if (!isOpen) cancel();
        }}
        title={t(dialog === "outcome" ? "m88.run.outcome" : "m88.run.submission")}
        description={t(
          dialog === "outcome" ? "m88.run.outcomeDescription" : "m88.run.submissionDescription",
        )}
      >
        <form noValidate className="space-y-3" onSubmit={(event) => void save(event)}>
          {dialog === "submission" && (
            <Input
              name="reference"
              label={t("m88.run.reference")}
              className="min-h-11"
              maxLength={100}
              disabled={disabled}
              error={invalid ? t("m88.run.referenceError") : undefined}
              onChange={() => setInvalid(false)}
            />
          )}
          {dialog === "outcome" && (
            <fieldset disabled={disabled} className="min-w-0 space-y-3">
              <Select
                label={t("m88.run.outcomeChoice")}
                className="min-h-11"
                value={outcome}
                options={outcomeOptions.map((value) => ({
                  value,
                  label: t(`m88.run.status.${value}`),
                }))}
                onChange={(event) => {
                  setOutcome(event.target.value);
                  setInvalid(false);
                }}
              />
              {outcome === "rejected" && (
                <Textarea
                  name="note"
                  label={t("m88.run.rejectionNote")}
                  required
                  maxLength={1000}
                  error={invalid ? t("m88.run.rejectionError") : undefined}
                  onChange={() => setInvalid(false)}
                />
              )}
            </fieldset>
          )}
          {error}
          <M88DialogButtons
            online={online}
            busy={action.busy}
            unavailable={dialog !== nextDialog}
            cancel={cancel}
          />
        </form>
      </Modal>
      {!dialog && error}
      <p role="status" className="empty:sr-only">
        {action.status && t(action.status)}
      </p>
    </div>
  );
}
