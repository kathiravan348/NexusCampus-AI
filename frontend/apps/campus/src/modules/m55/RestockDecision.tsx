import { RestockDecisionInputSchema, type RestockSuggestion } from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useDecideRestock } from "@nexus/services";
import { Button, Input, Modal } from "@nexus/ui-core";
import { useState, type FormEvent } from "react";
import { useOnline } from "../../app/RouteGuard";
import { m55ErrorKey, useM55Permission } from "./actionError";
import { useVariantLabel } from "./ProductsTab";

function EditLineInput({
  variantId,
  value,
  error,
  onChange,
}: {
  readonly variantId: string;
  readonly value: string;
  readonly error: MessageKey | undefined;
  readonly onChange: (next: string) => void;
}) {
  const t = useText();
  const label = useVariantLabel(variantId);

  return (
    <Input
      type="text"
      inputMode="numeric"
      label={label}
      value={value}
      required
      className="min-h-11"
      onChange={(event) => onChange(event.target.value)}
      {...(error ? { error: t(error) } : {})}
    />
  );
}

function EditRestockForm({
  suggestion,
  onClose,
  onSuccess,
}: {
  readonly suggestion: RestockSuggestion;
  readonly onClose: () => void;
  readonly onSuccess: () => void;
}) {
  const t = useText();
  const online = useOnline();
  const decide = useDecideRestock();
  const [quantities, setQuantities] = useState<Readonly<Record<string, string>>>(() =>
    Object.fromEntries(
      suggestion.lines.map((line) => [line.variantId, String(line.suggestedQuantity)]),
    ),
  );
  const [lineErrors, setLineErrors] = useState<Readonly<Record<string, MessageKey | undefined>>>(
    {},
  );
  const [submitError, setSubmitError] = useState<MessageKey | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!online) {
      setSubmitError("m55.action.offline");
      return;
    }

    const errors: Record<string, MessageKey> = {};
    const lines: { variantId: string; suggestedQuantity: number }[] = [];
    for (const line of suggestion.lines) {
      const raw = (quantities[line.variantId] ?? "").trim();
      const qty = /^\d+$/.test(raw) ? Number(raw) : NaN;
      if (!Number.isInteger(qty) || qty < 1 || qty > 5000) {
        errors[line.variantId] = "m55.restock.edit.quantityInvalid";
      } else {
        lines.push({ variantId: line.variantId, suggestedQuantity: qty });
      }
    }
    if (Object.keys(errors).length > 0) {
      setLineErrors(errors);
      setSubmitError(null);
      return;
    }

    const parsed = RestockDecisionInputSchema.safeParse({ decision: "edited", lines });
    if (!parsed.success) {
      setSubmitError("m55.action.invalid");
      return;
    }

    setLineErrors({});
    setSubmitError(null);
    try {
      await decide.mutateAsync({ suggestionId: suggestion.id, input: parsed.data });
      onClose();
      onSuccess();
    } catch (err) {
      setSubmitError(m55ErrorKey(err));
    }
  }

  return (
    <form noValidate onSubmit={(event) => void handleSubmit(event)} className="space-y-3">
      {suggestion.lines.map((line) => (
        <EditLineInput
          key={line.variantId}
          variantId={line.variantId}
          value={quantities[line.variantId] ?? ""}
          error={lineErrors[line.variantId]}
          onChange={(next) => {
            setQuantities((prev) => ({ ...prev, [line.variantId]: next }));
            setLineErrors((prev) => ({ ...prev, [line.variantId]: undefined }));
            setSubmitError(null);
          }}
        />
      ))}
      {!online && <p className="text-body-sm text-text-secondary">{t("m55.action.offline")}</p>}
      {submitError && (
        <p role="alert" className="text-body-sm text-danger-text">
          {t(submitError)}
        </p>
      )}
      <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
        <Button
          variant="secondary"
          className="min-h-11"
          disabled={decide.isPending}
          onClick={onClose}
        >
          {t("common.cancel")}
        </Button>
        <Button
          type="submit"
          variant="primary"
          className="min-h-11"
          disabled={!online || decide.isPending}
        >
          {decide.isPending ? t("m55.action.saving") : t("m55.restock.edit.save")}
        </Button>
      </div>
    </form>
  );
}

/**
 * Online-only human decision controls for a pending AI restock suggestion (`m55.store.manage`).
 * Decided suggestions show no controls (A-3…A-5).
 */
export function RestockDecision({
  suggestion,
  onNotice,
}: {
  readonly suggestion: RestockSuggestion;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const online = useOnline();
  const canManage = useM55Permission("m55.store.manage");
  const decide = useDecideRestock();
  const [editOpen, setEditOpen] = useState(false);
  const [error, setError] = useState<MessageKey | null>(null);

  if (!canManage || suggestion.decision !== "pending") return null;

  async function submitDecision(decision: "accepted" | "rejected") {
    if (!online) {
      setError("m55.action.offline");
      return;
    }
    setError(null);
    try {
      await decide.mutateAsync({ suggestionId: suggestion.id, input: { decision } });
      onNotice(decision === "accepted" ? "m55.restock.accepted" : "m55.restock.rejected");
    } catch (err) {
      setError(m55ErrorKey(err));
    }
  }

  return (
    <div className="space-y-2 border-t border-border-default pt-2">
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="primary"
          size="sm"
          className="min-h-11"
          disabled={!online || decide.isPending}
          onClick={() => void submitDecision("accepted")}
        >
          {t("m55.restock.accept")}
        </Button>
        <Modal
          open={editOpen}
          onOpenChange={setEditOpen}
          trigger={
            <Button
              type="button"
              variant="secondary"
              size="sm"
              className="min-h-11"
              disabled={!online || decide.isPending}
            >
              {t("m55.restock.edit.open")}
            </Button>
          }
          title={t("m55.restock.edit.title")}
          description={t("m55.restock.edit.description")}
        >
          {editOpen && (
            <EditRestockForm
              suggestion={suggestion}
              onClose={() => setEditOpen(false)}
              onSuccess={() => onNotice("m55.restock.edited")}
            />
          )}
        </Modal>
        <Button
          type="button"
          variant="danger"
          size="sm"
          className="min-h-11"
          disabled={!online || decide.isPending}
          onClick={() => void submitDecision("rejected")}
        >
          {t("m55.restock.reject")}
        </Button>
      </div>
      {error && (
        <p role="alert" className="text-body-sm text-danger-text">
          {t(error)}
        </p>
      )}
    </div>
  );
}
