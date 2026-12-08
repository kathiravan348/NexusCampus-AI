import {
  AidApplicationInputSchema,
  type AidApplication,
  type AidProgramme,
} from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import {
  useApplyForAid,
  useCalendars,
  useSubmitAidApplication,
  useWithdrawAidApplication,
} from "@nexus/services";
import { Button, Modal, Select, Textarea } from "@nexus/ui-core";
import { useRef, useState, type FormEvent, type RefObject } from "react";
import { TimeQueryState } from "../m49/StaffPicker";
import { restoreAidFocus, useAidAction } from "./actionError";

export interface AidLearnerOption {
  readonly value: string;
  readonly label: string;
  readonly institutionId: string;
}

export function ApplyAction({
  programmes,
  learners,
  online,
}: {
  readonly programmes: readonly AidProgramme[];
  readonly learners: readonly AidLearnerOption[];
  readonly online: boolean;
}) {
  const t = useText();
  const apply = useApplyForAid();
  const action = useAidAction(online);
  const [draft, setDraft] = useState<{ clientId: string } | null>(null);
  const [learnerId, setLearnerId] = useState("");
  const [yearId, setYearId] = useState("");
  const learner = learners.find((option) => option.value === learnerId);
  const years = useCalendars(learner?.institutionId ?? null);
  const [invalid, setInvalid] = useState(false);
  const disabled = action.busy || !online;

  function changeOpen(open: boolean) {
    if (action.pending.current) return;
    action.clear();
    setInvalid(false);
    setLearnerId("");
    setYearId("");
    setDraft(open ? { clientId: crypto.randomUUID() } : null);
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft || action.pending.current) return;
    const form = new FormData(event.currentTarget);
    const programmeId = form.get("programme");
    const parsed = AidApplicationInputSchema.safeParse({
      clientId: draft.clientId,
      programmeId,
      learnerId,
      academicYearId: yearId,
      statement: String(form.get("statement") ?? "").trim() || null,
      documentFileIds: [],
    });
    if (
      !parsed.success ||
      !programmes.some((row) => row.id === programmeId) ||
      !learner ||
      !years.data?.items.some((row) => row.id === yearId)
    ) {
      setInvalid(true);
      return;
    }
    if (await action.run(() => apply.mutateAsync(parsed.data), "m87.action.applied")) {
      setDraft(null);
      setLearnerId("");
      setYearId("");
      apply.reset();
    }
  }

  const placeholder = { value: "", label: t("m87.apply.choose") };
  return (
    <div className="space-y-2">
      <Modal
        open={draft !== null}
        onOpenChange={changeOpen}
        title={t("m87.apply.title")}
        description={t("m87.apply.description")}
        trigger={
          <Button
            className="min-h-11"
            disabled={disabled || programmes.length === 0 || learners.length === 0}
            aria-describedby={online ? undefined : "m87-offline"}
          >
            {t("m87.apply.title")}
          </Button>
        }
      >
        <form className="space-y-3" onSubmit={(event) => void save(event)}>
          <fieldset disabled={disabled} className="min-w-0 space-y-3">
            <Select
              name="programme"
              label={t("m87.apply.programme")}
              className="min-h-11"
              required
              options={[
                placeholder,
                ...programmes.map((row) => ({ value: row.id, label: row.name })),
              ]}
            />
            <Select
              name="learner"
              label={t("m87.apply.learner")}
              className="min-h-11"
              value={learnerId}
              required
              options={[placeholder, ...learners]}
              onChange={(event) => {
                setLearnerId(event.target.value);
                setYearId("");
              }}
            />
            <Select
              name="year"
              label={t("m87.apply.year")}
              className="min-h-11"
              required
              disabled={!years.data}
              value={yearId}
              options={[
                placeholder,
                ...(years.data?.items.map((row) => ({ value: row.id, label: row.academicYear })) ??
                  []),
              ]}
              onChange={(event) => setYearId(event.target.value)}
            />
            {learner && !years.data && <TimeQueryState query={years} />}
            <Textarea name="statement" label={t("m87.apply.statement")} maxLength={4000} />
          </fieldset>
          {!online && <p>{t("m87.action.offline")}</p>}
          {(action.error || invalid) && (
            <p role="alert" className="text-danger-text">
              {t(action.error ?? "m87.action.invalid")}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button
              className="min-h-11"
              variant="secondary"
              disabled={action.busy}
              onClick={() => changeOpen(false)}
            >
              {t("common.cancel")}
            </Button>
            <Button type="submit" className="min-h-11" disabled={disabled || !yearId}>
              {t("m87.apply.save")}
            </Button>
          </div>
        </form>
      </Modal>
      <p role="status" className="empty:sr-only">
        {action.status && t(action.status)}
      </p>
    </div>
  );
}

export function ApplicationActions({
  application,
  online,
  focusTarget,
}: {
  readonly application: AidApplication;
  readonly online: boolean;
  readonly focusTarget: RefObject<HTMLElement>;
}) {
  const t = useText();
  const submit = useSubmitAidApplication();
  const withdraw = useWithdrawAidApplication();
  const action = useAidAction(online);
  const [confirming, setConfirming] = useState(false);
  const withdrawTrigger = useRef<HTMLButtonElement>(null);
  const maySubmit = application.status === "draft";
  const mayWithdraw = maySubmit || ["submitted", "under_review"].includes(application.status);
  const disabled = !online || action.busy;
  const offlineHint = online ? undefined : "m87-offline";
  const error = action.error && (
    <p role="alert" className="text-danger-text">
      {t(action.error)}
    </p>
  );

  async function submitDraft(trigger: HTMLButtonElement) {
    if (!maySubmit) return;
    const hadFocus = trigger === document.activeElement;
    if (
      (await action.run(
        () => submit.mutateAsync({ applicationId: application.id }),
        "m87.action.submitted",
      )) &&
      hadFocus
    ) {
      restoreAidFocus(trigger, focusTarget.current);
    }
  }

  function changeConfirming(open: boolean) {
    if (action.pending.current) return;
    action.clear();
    setConfirming(open);
    if (!open) restoreAidFocus(withdrawTrigger.current, focusTarget.current);
  }

  async function withdrawDraft() {
    if (!mayWithdraw) return;
    if (
      await action.run(
        () => withdraw.mutateAsync({ applicationId: application.id }),
        "m87.action.withdrawn",
      )
    ) {
      setConfirming(false);
      restoreAidFocus(withdrawTrigger.current, focusTarget.current);
    }
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        {maySubmit && (
          <Button
            className="min-h-11"
            disabled={disabled}
            aria-describedby={offlineHint}
            onClick={(event) => void submitDraft(event.currentTarget)}
          >
            {t("m87.action.submit")}
          </Button>
        )}
        {(mayWithdraw || confirming) && (
          <Modal
            open={confirming}
            onOpenChange={changeConfirming}
            title={t("m87.action.withdraw")}
            description={t("m87.action.withdrawConfirm")}
            trigger={
              mayWithdraw && (
                <Button
                  ref={withdrawTrigger}
                  className="min-h-11"
                  variant="secondary"
                  disabled={disabled}
                  aria-describedby={offlineHint}
                >
                  {t("m87.action.withdraw")}
                </Button>
              )
            }
          >
            <div className="space-y-3">
              {!online && <p>{t("m87.action.offline")}</p>}
              {error}
              <div className="flex flex-wrap gap-2">
                <Button
                  className="min-h-11"
                  variant="secondary"
                  disabled={action.busy}
                  onClick={() => changeConfirming(false)}
                >
                  {t("common.cancel")}
                </Button>
                <Button
                  className="min-h-11"
                  disabled={disabled || !mayWithdraw}
                  onClick={() => void withdrawDraft()}
                >
                  {t("m87.action.confirm")}
                </Button>
              </div>
            </div>
          </Modal>
        )}
      </div>
      {!confirming && error}
      <p role="status" className="empty:sr-only">
        {action.status && t(action.status)}
      </p>
    </div>
  );
}
