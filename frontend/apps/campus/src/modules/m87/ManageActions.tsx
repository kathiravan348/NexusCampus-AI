import {
  AidApplicationDecisionInputSchema,
  type AidApplication,
  type AidApplicationDecisionInput,
  type AidEligibilityMatch,
  type AidMatchDecisionInput,
} from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import {
  useDecideAidApplication,
  useDecideAidEligibilityMatch,
  useReviewAidApplication,
} from "@nexus/services";
import { Badge, Button, Modal, Textarea } from "@nexus/ui-core";
import { useRef, useState, type FormEvent, type RefObject } from "react";
import { camel } from "../m38/SupportPlanList";
import { restoreAidFocus, useAidAction } from "./actionError";

const decisionLabels = { approved: "m87.manage.approve", rejected: "m87.manage.reject" } as const;

export function ManageActions({
  application,
  online,
  focusTarget,
}: {
  readonly application: AidApplication;
  readonly online: boolean;
  readonly focusTarget: RefObject<HTMLElement>;
}) {
  const t = useText();
  const review = useReviewAidApplication();
  const decide = useDecideAidApplication();
  const action = useAidAction(online);
  const [decision, setDecision] = useState<AidApplicationDecisionInput["decision"] | null>(null);
  const [noteError, setNoteError] = useState(false);
  const trigger = useRef<HTMLButtonElement | null>(null);
  const canReview = application.status === "submitted";
  const canDecide = application.status === "under_review";
  const disabled = !online || action.busy;
  const offlineHint = online ? undefined : "m87-offline";
  const error = action.error && (
    <p role="alert" className="text-danger-text">
      {t(action.error)}
    </p>
  );

  async function startReview(button: HTMLButtonElement) {
    if (!canReview) return;
    const hadFocus = document.activeElement === button;
    if (
      (await action.run(
        () => review.mutateAsync({ applicationId: application.id }),
        "m87.action.reviewStarted",
      )) &&
      hadFocus
    ) {
      restoreAidFocus(button, focusTarget.current);
    }
  }

  function close() {
    if (action.pending.current) return;
    action.clear();
    setDecision(null);
    restoreAidFocus(trigger.current, focusTarget.current);
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!decision || !canDecide || action.pending.current) return;
    const form = new FormData(event.currentTarget);
    const input = AidApplicationDecisionInputSchema.safeParse({
      decision,
      note: String(form.get("note") ?? "").trim() || null,
    });
    if (!input.success) {
      setNoteError(true);
      event.currentTarget.querySelector("textarea")?.focus();
      return;
    }
    if (
      await action.run(
        () => decide.mutateAsync({ applicationId: application.id, input: input.data }),
        decision === "approved" ? "m87.action.approved" : "m87.action.rejected",
      )
    ) {
      setDecision(null);
      decide.reset();
      restoreAidFocus(trigger.current, focusTarget.current);
    }
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        {canReview && (
          <Button
            className="min-h-11"
            disabled={disabled}
            aria-describedby={offlineHint}
            onClick={(event) => void startReview(event.currentTarget)}
          >
            {t("m87.manage.review")}
          </Button>
        )}
        {canDecide &&
          (["approved", "rejected"] as const).map((next) => (
            <Button
              key={next}
              className="min-h-11"
              variant={next === "rejected" ? "secondary" : "primary"}
              disabled={disabled}
              aria-describedby={offlineHint}
              onClick={(event) => {
                if (action.pending.current) return;
                trigger.current = event.currentTarget;
                action.clear();
                setNoteError(false);
                setDecision(next);
              }}
            >
              {t(decisionLabels[next])}
            </Button>
          ))}
      </div>
      <Modal
        open={decision !== null}
        onOpenChange={(open) => {
          if (!open) close();
        }}
        title={t(decisionLabels[decision ?? "approved"])}
        description={t("m87.manage.confirm")}
      >
        <form noValidate className="space-y-3" onSubmit={(event) => void save(event)}>
          <Textarea
            name="note"
            label={t(decision === "rejected" ? "m87.manage.noteRequired" : "m87.manage.note")}
            required={decision === "rejected"}
            maxLength={500}
            disabled={disabled}
            error={noteError ? t("m87.manage.noteError") : undefined}
            onChange={() => setNoteError(false)}
          />
          {!online && <p>{t("m87.action.offline")}</p>}
          {error}
          <div className="flex flex-wrap gap-2">
            <Button className="min-h-11" variant="secondary" disabled={action.busy} onClick={close}>
              {t("common.cancel")}
            </Button>
            <Button type="submit" className="min-h-11" disabled={disabled || !canDecide}>
              {t("m87.action.confirm")}
            </Button>
          </div>
        </form>
      </Modal>
      {!decision && error}
      <p role="status" className="empty:sr-only">
        {action.status && t(action.status)}
      </p>
    </div>
  );
}

export function MatchActions({
  match,
  online,
  programmeNames,
}: {
  readonly match: AidEligibilityMatch;
  readonly online: boolean;
  readonly programmeNames: ReadonlyMap<string, string>;
}) {
  const t = useText();
  const decide = useDecideAidEligibilityMatch();
  const action = useAidAction(online);
  const heading = useRef<HTMLHeadingElement>(null);
  const pending = match.decision === "pending";

  async function save(decision: AidMatchDecisionInput["decision"], button: HTMLButtonElement) {
    if (!pending) return;
    const hadFocus = document.activeElement === button;
    if (
      (await action.run(
        () => decide.mutateAsync({ matchId: match.id, input: { decision } }),
        decision === "accepted" ? "m87.match.acceptedNotice" : "m87.match.rejectedNotice",
      )) &&
      hadFocus
    ) {
      restoreAidFocus(button, heading.current);
    }
  }

  return (
    <li className="space-y-2 rounded-lg border border-border-default p-3">
      <h4 ref={heading} tabIndex={-1}>
        <Badge>{t("m87.match.ai")}</Badge>
      </h4>
      <Badge>{t(`m87.match.status.${camel(match.decision)}`)}</Badge>
      <ul aria-label={t("m87.match.programmes")} className="list-disc ps-5">
        {match.suggestedProgrammeIds.map((id) => (
          <li key={id}>{programmeNames.get(id) ?? t("m87.programme.unavailable")}</li>
        ))}
      </ul>
      {match.reasons && (
        <ul aria-label={t("m87.match.reasons")} className="list-disc ps-5">
          {match.reasons.map((reason, index) => (
            <li key={index}>{reason}</li>
          ))}
        </ul>
      )}
      {pending && (
        <div className="flex flex-wrap gap-2">
          {(["accepted", "rejected"] as const).map((decision) => (
            <Button
              key={decision}
              className="min-h-11"
              variant={decision === "accepted" ? "primary" : "secondary"}
              disabled={!online || action.busy}
              aria-describedby={online ? undefined : "m87-offline"}
              onClick={(event) => void save(decision, event.currentTarget)}
            >
              {t(decision === "accepted" ? "m87.match.accept" : "m87.manage.reject")}
            </Button>
          ))}
        </div>
      )}
      {action.error && (
        <p role="alert" className="text-danger-text">
          {t(action.error)}
        </p>
      )}
      <p role="status" className="empty:sr-only">
        {action.status && t(action.status)}
      </p>
    </li>
  );
}
