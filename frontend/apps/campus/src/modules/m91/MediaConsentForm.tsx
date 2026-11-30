import type { MediaConsentAnswer } from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import {
  ApiRequestError,
  useAnswerMediaConsent,
  useLearnerMediaConsents,
  useLearners,
} from "@nexus/services";
import { Button, EmptyState, Select } from "@nexus/ui-core";
import { useId, useState, type FormEvent } from "react";
import { useOnline } from "../../app/RouteGuard";
import { readFailed } from "../m35/MasteryList";
import { camel, usePlanLearnerName } from "../m38/SupportPlanList";

type Answer = MediaConsentAnswer["status"];
const ANSWERS: readonly Answer[] = ["allowed", "opted_out"];

/** A guardian answers "share photos and videos of my child" (online only, NEX-276). */
export function MediaConsentForm() {
  const t = useText();
  const online = useOnline();
  const prefix = useId();
  const name = usePlanLearnerName();
  const learners = useLearners();
  const [choice, setChoice] = useState("");
  const ids = learners.data?.items.map((l) => l.id) ?? [];
  const learnerId = ids.includes(choice) ? choice : (ids[0] ?? "");
  const consents = useLearnerMediaConsents(learnerId || null);
  const save = useAnswerMediaConsent(learnerId);
  const [answer, setAnswer] = useState<Answer | "">("");
  const [outcome, setOutcome] = useState<"saved" | "notYours" | "failed" | "choose" | null>(null);

  if (readFailed(learners)) return <EmptyState tone="error" title={t("common.error")} />;
  if (!learners.data) return <p role="status">{t("common.loading")}</p>;
  if (ids.length === 0) return <EmptyState title={t("m91.sharing.noChildren")} />;

  const current = consents.data?.items.find((row) => row.learnerId === learnerId);
  const status = current?.status ?? "pending";

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!online || save.isPending) return;
    if (!answer) return setOutcome("choose");
    setOutcome(null);
    save.mutate(
      { status: answer },
      {
        onSuccess: () => setOutcome("saved"),
        onError: (error) =>
          setOutcome(
            error instanceof ApiRequestError && error.status === 404 ? "notYours" : "failed",
          ),
      },
    );
  }

  return (
    <form className="space-y-4 pt-4" noValidate onSubmit={submit}>
      <p className="text-body text-text-secondary">{t("m91.sharing.intro")}</p>
      <Select
        label={t("m91.sharing.child")}
        value={learnerId}
        options={ids.map((id, i) => ({ value: id, label: name(id, i) }))}
        onChange={(e) => {
          setChoice(e.target.value);
          setAnswer("");
          setOutcome(null);
        }}
      />
      <p className="font-semibold text-text-primary" data-testid="m91-current">
        {t("m91.sharing.current", { answer: t(`m91.sharing.status.${camel(status)}`) })}
      </p>
      <fieldset className="min-w-0 space-y-2" disabled={save.isPending}>
        <legend className="text-text-primary">{t("m91.sharing.question")}</legend>
        <div className="flex flex-wrap gap-2">
          {ANSWERS.map((value) => (
            <label
              key={value}
              className="flex min-h-11 items-center gap-2 rounded-md border border-border-default px-3"
            >
              <input
                type="radio"
                name={prefix + "answer"}
                value={value}
                checked={answer === value}
                onChange={() => setAnswer(value)}
              />
              {t(`m91.sharing.answer.${camel(value)}`)}
            </label>
          ))}
        </div>
      </fieldset>
      {outcome && (
        <p
          role={outcome === "saved" ? "status" : "alert"}
          className={
            outcome === "saved" ? "text-body-sm text-text-primary" : "text-body-sm text-danger-text"
          }
        >
          {t(`m91.sharing.outcome.${outcome}`)}
        </p>
      )}
      {!online && <p className="text-body-sm text-text-secondary">{t("m91.sharing.offline")}</p>}
      <Button type="submit" className="min-h-11" disabled={!online || save.isPending}>
        {t("m91.sharing.save")}
      </Button>
    </form>
  );
}
