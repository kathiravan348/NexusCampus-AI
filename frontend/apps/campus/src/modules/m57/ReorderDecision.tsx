import { StockReorderDecisionInputSchema, type StockReorderSuggestion } from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import { useDecideReorderSuggestion } from "@nexus/services";
import { Button, Input, Modal } from "@nexus/ui-core";
import { useRef, useState, type FormEvent } from "react";
import { useOnline } from "../../app/RouteGuard";
import { formField, formQuantity, useInventoryWrite } from "./actionError";

const ACTIONS = ["accepted", "edited", "rejected"] as const;

export function ReorderDecision({ suggestion }: { readonly suggestion: StockReorderSuggestion }) {
  const t = useText();
  const online = useOnline();
  const decide = useDecideReorderSuggestion();
  const { busy, error, setError, save } = useInventoryWrite();
  const [decision, setDecision] = useState<(typeof ACTIONS)[number] | null>(null);
  const trigger = useRef<HTMLButtonElement | null>(null);
  const heading = useRef<HTMLHeadingElement | null>(null);

  function close() {
    setDecision(null);
    requestAnimationFrame(() => {
      if (trigger.current?.isConnected && !trigger.current.disabled) trigger.current.focus();
      else heading.current?.focus();
    });
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!online || !navigator.onLine || !decision || suggestion.decision !== "pending") return;
    const parsed = StockReorderDecisionInputSchema.safeParse({
      decision,
      decidedQuantity:
        decision === "edited"
          ? formQuantity(formField(new FormData(event.currentTarget), "quantity"))
          : null,
    });
    if (!parsed.success) {
      setError("m57.action.invalid");
      return;
    }
    void save(async () => {
      await decide.mutateAsync({ suggestionId: suggestion.id, input: parsed.data });
      close();
    });
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        {ACTIONS.map((action) => (
          <Button
            key={action}
            variant="secondary"
            className="min-h-11 min-w-11"
            disabled={!online || busy}
            onClick={(event) => {
              trigger.current = event.currentTarget;
              heading.current = event.currentTarget.closest("li")?.querySelector("h3") ?? null;
              setError(null);
              setDecision(action);
            }}
          >
            {t(`m57.reorderAction.${action}`)}
          </Button>
        ))}
      </div>
      {!online && <p className="text-body-sm text-text-secondary">{t("m57.action.offline")}</p>}
      <Modal
        open={decision !== null}
        onOpenChange={(next) => !next && !busy && close()}
        title={t(decision ? `m57.reorderAction.${decision}` : "m57.action.confirm")}
        description={t("m57.reorderAction.noRequisition")}
      >
        <form noValidate onSubmit={submit} className="space-y-3">
          {decision === "edited" && (
            <Input
              name="quantity"
              label={t("m57.action.quantity")}
              type="number"
              min={1}
              step={1}
              defaultValue={suggestion.suggestedQuantity}
              required
              disabled={busy}
              className="min-h-11"
            />
          )}
          {!online && <p className="text-body-sm text-text-secondary">{t("m57.action.offline")}</p>}
          {error && (
            <p role="alert" className="text-body-sm text-danger-text">
              {t(error)}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="secondary"
              className="min-h-11 min-w-11"
              onClick={close}
              disabled={busy}
            >
              {t("common.cancel")}
            </Button>
            <Button type="submit" className="min-h-11 min-w-11" disabled={!online || busy}>
              {t("m57.action.confirm")}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
