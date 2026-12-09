import {
  ProcurementQuoteComparisonDecisionInputSchema,
  type ProcurementQuoteComparison,
} from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import { useDecideQuoteComparison } from "@nexus/services";
import { Button, Modal, Select } from "@nexus/ui-core";
import { useRef, useState, type FormEvent } from "react";
import { formField } from "../m57/actionError";
import { useProcurementWrite } from "./actionError";

const decisions = ["accepted", "overridden", "rejected"] as const;
type Decision = (typeof decisions)[number];

export function ComparisonDecision({
  comparison,
  canAccept,
  alternatives,
}: {
  readonly comparison: ProcurementQuoteComparison;
  readonly canAccept: boolean;
  readonly alternatives: readonly { value: string; label: string }[];
}) {
  const t = useText();
  const decide = useDecideQuoteComparison();
  const { online, busy, error, setError, save } = useProcurementWrite();
  const [decision, setDecision] = useState<Decision | null>(null);
  const [invalidChoice, setInvalidChoice] = useState(false);
  const trigger = useRef<HTMLButtonElement | null>(null);
  const aiLabel = useRef<HTMLParagraphElement | null>(null);
  const picker = useRef<HTMLSelectElement>(null);

  function close() {
    setDecision(null);
    requestAnimationFrame(() => {
      if (trigger.current?.isConnected && !trigger.current.disabled) trigger.current.focus();
      else aiLabel.current?.focus();
    });
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!decision || comparison.decision !== "pending") return;
    if (decision === "accepted" && !canAccept) return;
    const chosenQuoteId =
      decision === "overridden" ? formField(new FormData(event.currentTarget), "quote") : null;
    const parsed = ProcurementQuoteComparisonDecisionInputSchema.safeParse({
      decision,
      chosenQuoteId,
    });
    if (
      !parsed.success ||
      (chosenQuoteId !== null && !alternatives.some(({ value }) => value === chosenQuoteId))
    ) {
      setInvalidChoice(true);
      setError(null);
      requestAnimationFrame(() => picker.current?.focus());
      return;
    }
    setInvalidChoice(false);
    void save(async () => {
      await decide.mutateAsync({ comparisonId: comparison.id, input: parsed.data });
      close();
    });
  }

  return (
    <>
      {comparison.decision === "pending" && (
        <>
          <p className="text-text-secondary">{t("m58.comparisonAction.noOrder")}</p>
          <div className="flex flex-wrap gap-2">
            {decisions.map((value) => (
              <Button
                key={value}
                variant="secondary"
                className="min-h-14"
                disabled={
                  !online ||
                  busy ||
                  (value === "accepted" && !canAccept) ||
                  (value === "overridden" && !alternatives.length)
                }
                onClick={(event) => {
                  trigger.current = event.currentTarget;
                  aiLabel.current =
                    event.currentTarget.closest("li")?.querySelector("p[tabindex]") ?? null;
                  setError(null);
                  setInvalidChoice(false);
                  setDecision(value);
                }}
              >
                {t(`m58.comparisonAction.${value}`)}
              </Button>
            ))}
          </div>
        </>
      )}
      <Modal
        className="[&>div:first-child>button]:min-h-14 [&>div:first-child>button]:min-w-14"
        title={t(`m58.comparisonAction.${decision ?? "accepted"}`)}
        description={t("m58.comparisonAction.noOrder")}
        open={decision !== null}
        onOpenChange={(next) => !next && !busy && close()}
      >
        <form noValidate onSubmit={submit} className="space-y-3">
          {decision === "overridden" && (
            <Select
              ref={picker}
              name="quote"
              className="min-h-14"
              label={t("m58.comparisonAction.quote")}
              error={invalidChoice ? t("m58.action.invalidField") : undefined}
              onChange={() => setInvalidChoice(false)}
              options={[{ value: "", label: t("common.selectOption") }, ...alternatives]}
              disabled={busy || !online}
              required
            />
          )}
          {!online && <p role="status">{t("m58.action.offline")}</p>}
          {error && (
            <p role="alert" className="text-body-sm text-danger-text">
              {t(error)}
            </p>
          )}
          <Button
            type="submit"
            className="min-h-14"
            disabled={
              !online ||
              busy ||
              comparison.decision !== "pending" ||
              (decision === "accepted" && !canAccept)
            }
          >
            {t("m58.action.confirm")}
          </Button>
        </form>
      </Modal>
    </>
  );
}
