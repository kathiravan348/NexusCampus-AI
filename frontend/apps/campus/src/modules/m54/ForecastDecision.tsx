import { ForecastDecisionInputSchema, type DemandForecast } from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useDecideForecast } from "@nexus/services";
import { Button, Input, Modal } from "@nexus/ui-core";
import { useState, type FormEvent } from "react";
import { useOnline } from "../../app/RouteGuard";
import { m54ErrorKey, useM54Permission } from "./actionError";

function EditForecastForm({
  forecast,
  itemNameById,
  onClose,
  onSuccess,
}: {
  readonly forecast: DemandForecast;
  readonly itemNameById: ReadonlyMap<string, string>;
  readonly onClose: () => void;
  readonly onSuccess: () => void;
}) {
  const t = useText();
  const online = useOnline();
  const decide = useDecideForecast();
  const [quantities, setQuantities] = useState<Readonly<Record<string, string>>>(() => {
    const initial: Record<string, string> = {};
    for (const line of forecast.lines) {
      initial[line.itemId] = String(line.expectedPortions);
    }
    return initial;
  });
  const [fieldErrors, setFieldErrors] = useState<Readonly<Record<string, MessageKey>>>({});
  const [submitError, setSubmitError] = useState<MessageKey | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!online) return setSubmitError("m54.action.offline");

    const nextErrors: Record<string, MessageKey> = {};
    const lines: { itemId: string; expectedPortions: number }[] = [];
    for (const line of forecast.lines) {
      const raw = (quantities[line.itemId] ?? "").trim();
      const parsedQty = /^\d+$/.test(raw) ? Number.parseInt(raw, 10) : Number.NaN;
      if (!Number.isInteger(parsedQty) || parsedQty < 0 || parsedQty > 5000) {
        nextErrors[line.itemId] = "m54.forecast.edit.quantityInvalid";
      } else {
        lines.push({ itemId: line.itemId, expectedPortions: parsedQty });
      }
    }
    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors);
      setSubmitError(null);
      return;
    }

    const parsed = ForecastDecisionInputSchema.safeParse({ decision: "edited", lines });
    if (!parsed.success) {
      setSubmitError("m54.action.invalid");
      return;
    }

    setFieldErrors({});
    setSubmitError(null);
    try {
      await decide.mutateAsync({ forecastId: forecast.id, input: parsed.data });
      onClose();
      onSuccess();
    } catch (err) {
      setSubmitError(m54ErrorKey(err));
    }
  }

  return (
    <form noValidate onSubmit={(event) => void handleSubmit(event)} className="space-y-3">
      {forecast.lines.map((line) => (
        <Input
          key={line.itemId}
          type="number"
          min={0}
          max={5000}
          label={itemNameById.get(line.itemId) ?? t("m54.preorder.unknownItem")}
          value={quantities[line.itemId] ?? "0"}
          required
          className="min-h-11"
          onChange={(event) => {
            setQuantities((prev) => ({ ...prev, [line.itemId]: event.target.value }));
            setFieldErrors((prev) => {
              const copy = { ...prev };
              delete copy[line.itemId];
              return copy;
            });
            setSubmitError(null);
          }}
          {...(fieldErrors[line.itemId] ? { error: t(fieldErrors[line.itemId]!) } : {})}
        />
      ))}
      {!online && <p className="text-body-sm text-text-secondary">{t("m54.action.offline")}</p>}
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
          {decide.isPending ? t("m54.action.saving") : t("m54.forecast.edit.submit")}
        </Button>
      </div>
    </form>
  );
}

/** Online-only human decision controls on a `pending` AI demand forecast (`m54.menu.manage`). */
export function ForecastDecision({
  forecast,
  itemNameById,
  onNotice,
}: {
  readonly forecast: DemandForecast;
  readonly itemNameById: ReadonlyMap<string, string>;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const online = useOnline();
  const canManage = useM54Permission("m54.menu.manage");
  const decide = useDecideForecast();
  const [editOpen, setEditOpen] = useState(false);
  const [error, setError] = useState<MessageKey | null>(null);

  if (!canManage || forecast.decision !== "pending") return null;

  async function run(decision: "accepted" | "rejected", okKey: MessageKey) {
    if (!online) return setError("m54.action.offline");
    setError(null);
    try {
      await decide.mutateAsync({ forecastId: forecast.id, input: { decision } });
      onNotice(okKey);
    } catch (err) {
      setError(m54ErrorKey(err));
    }
  }

  return (
    <div className="space-y-2 pt-2">
      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant="primary"
          className="min-h-11"
          disabled={!online || decide.isPending}
          onClick={() => void run("accepted", "m54.forecast.accepted")}
        >
          {t("m54.forecast.accept.open")}
        </Button>
        <Modal
          open={editOpen}
          onOpenChange={setEditOpen}
          trigger={
            <Button variant="secondary" className="min-h-11" disabled={!online || decide.isPending}>
              {t("m54.forecast.edit.open")}
            </Button>
          }
          title={t("m54.forecast.edit.title")}
          description={t("m54.forecast.edit.description")}
        >
          {editOpen && (
            <EditForecastForm
              forecast={forecast}
              itemNameById={itemNameById}
              onClose={() => setEditOpen(false)}
              onSuccess={() => onNotice("m54.forecast.edited")}
            />
          )}
        </Modal>
        <Button
          variant="danger"
          className="min-h-11"
          disabled={!online || decide.isPending}
          onClick={() => void run("rejected", "m54.forecast.rejected")}
        >
          {t("m54.forecast.reject.open")}
        </Button>
      </div>
      {!online && <p className="text-body-sm text-text-secondary">{t("m54.action.offline")}</p>}
      {error && (
        <p role="alert" className="text-body-sm text-danger-text">
          {t(error)}
        </p>
      )}
    </div>
  );
}
