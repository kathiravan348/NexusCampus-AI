import {
  PosSaleInputSchema,
  type CampusCard,
  type MenuItem,
  type PosPayment,
} from "@nexus/contracts";
import { formatMoney, isPseudoLocale, SOURCE_LOCALE, useText, type MessageKey } from "@nexus/i18n";
import {
  useCampusCards,
  useLocaleSettings,
  useMenuItems,
  useTenant,
  useThisDeviceId,
  type useRecordPosSale,
} from "@nexus/services";
import { Button, Input, Modal, Select, Textarea } from "@nexus/ui-core";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useOnline } from "../../app/RouteGuard";
import { useRuntime } from "../../app/TenantRuntime";
import { camel } from "../m38/SupportPlanList";
import { isAllergyCheckConflict, saleErrorKey, useM54Permission } from "./actionError";
import { CardDigitsInput, NamedCardOption, useCardDigits } from "../m56/CardDigits";
import { DialogFooter } from "./MenusTab";
import { PreOrderPicker } from "./PreOrderPicker";

export type PosSaleMutation = ReturnType<typeof useRecordPosSale>;
interface DraftLine {
  readonly key: number;
  readonly itemId: string;
  readonly quantity: string;
}

/** Loads active campus cards only when the viewer holds `m56.wallet.read`. */
function ActiveCardsLoader({
  onCards,
}: {
  readonly onCards: (cards: readonly CampusCard[]) => void;
}) {
  const cards = useCampusCards({ status: "active" });
  useEffect(() => {
    if (cards.data) onCards(cards.data.items);
  }, [cards.data, onCards]);
  return null;
}

function TillSaleFields({
  deviceId,
  canReadWallet,
  recordSale,
  onClose,
  onNotice,
}: {
  readonly deviceId: string | null;
  readonly canReadWallet: boolean;
  readonly recordSale: PosSaleMutation;
  readonly onClose: () => void;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const { locale } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const tenant = useTenant();
  const localeSettings = useLocaleSettings();
  const menuItemsQuery = useMenuItems({ active: true });

  const campuses = tenant.data?.campuses ?? [];
  const activeItems = useMemo(
    () => (menuItemsQuery.data?.items ?? []).filter((i) => i.active),
    [menuItemsQuery.data],
  );
  const itemById = useMemo(
    () => new Map<string, MenuItem>(activeItems.map((i) => [i.id, i])),
    [activeItems],
  );

  const [cards, setCards] = useState<readonly CampusCard[]>([]);
  const [campusId, setCampusId] = useState("");
  const [buyerChoice, setBuyerChoice] = useState("");
  const [preOrderId, setPreOrderId] = useState("");
  const [payment, setPayment] = useState<PosPayment>("cash");
  const [lines, setLines] = useState<DraftLine[]>([{ key: 1, itemId: "", quantity: "1" }]);
  const [nextKey, setNextKey] = useState(2);
  const [allergyPrompt, setAllergyPrompt] = useState(false);
  const [overrideReason, setOverrideReason] = useState("");
  const [lineError, setLineError] = useState<MessageKey | null>(null);
  const [reasonError, setReasonError] = useState<MessageKey | null>(null);
  const [submitError, setSubmitError] = useState<MessageKey | null>(null);

  /** The same sale keeps its client id, so trying again after a lost answer cannot charge twice. */
  const attempt = useRef({ sale: "", clientId: "" });

  const effectiveCampusId = campusId || campuses[0]?.id || "";
  const search = useCardDigits(cards, "active");
  const selectedCard =
    buyerChoice === "" ? search.only : (search.cards.find((c) => c.id === buyerChoice) ?? null);
  const mayReadPreOrders = [
    useM54Permission("m54.preorder.create"),
    useM54Permission("m54.menu.manage"),
  ].includes(true);
  const online = useOnline();
  const effectivePayment: PosPayment = selectedCard ? payment : "cash";
  const currency = activeItems[0]?.currency ?? localeSettings.data?.currency ?? "USD";

  const resolvedLines = lines.map((l) => ({ ...l, itemId: l.itemId || activeItems[0]?.id || "" }));
  const total = resolvedLines.reduce((sum, line) => {
    const item = itemById.get(line.itemId);
    const qty = Number.parseInt(line.quantity, 10);
    return item && Number.isInteger(qty) && qty >= 1 && qty <= 20 ? sum + item.price * qty : sum;
  }, 0);

  const campusOptions = campuses.map((c) => ({ value: c.id, label: c.name }));
  const buyerOptions = [
    { value: "guest", label: t("m54.sale.buyer.guest") },
    ...(search.named ? [] : search.cards).map((c) => ({
      value: c.id,
      label: t(
        c.holderKind === "staff" ? "m54.sale.record.cardStaff" : "m54.sale.record.cardLearner",
        { last4: c.cardNumberLast4 },
      ),
    })),
  ];
  const paymentValues: readonly PosPayment[] = selectedCard
    ? ["wallet", "cash", "meal_plan"]
    : ["cash"];
  const paymentOptions = paymentValues.map((v) => ({
    value: v,
    label: t(`m54.sale.payment.${camel(v)}`),
  }));
  const itemOptions = activeItems.map((item) => ({
    value: item.id,
    label: `${item.name} (${formatMoney(item.price, item.currency, safeLocale)})`,
  }));

  /** A confirmation counts only for the buyer and the items it was given for. */
  const clearConfirmation = () => {
    setAllergyPrompt(false);
    setOverrideReason("");
    setReasonError(null);
    setSubmitError(null);
  };

  const updateLine = (key: number, patch: Partial<Pick<DraftLine, "itemId" | "quantity">>) => {
    setLines((prev) => prev.map((line) => (line.key === key ? { ...line, ...patch } : line)));
    setLineError(null);
    clearConfirmation();
  };

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!deviceId) return setSubmitError("m54.sale.record.deviceRequired");
    if (!effectiveCampusId) return setSubmitError("m54.sale.record.campusRequired");

    const saleLines: { itemId: string; quantity: number; unitPrice: number }[] = [];
    for (const line of resolvedLines) {
      const item = itemById.get(line.itemId);
      const quantity = Number.parseInt(line.quantity, 10);
      if (!item || !Number.isInteger(quantity) || quantity < 1 || quantity > 20) {
        return setLineError("m54.sale.record.linesRequired");
      }
      saleLines.push({ itemId: item.id, quantity, unitPrice: item.price });
    }
    if (saleLines.length === 0) return setLineError("m54.sale.record.linesRequired");

    const trimmedReason = overrideReason.trim();
    if (allergyPrompt && !trimmedReason)
      return setReasonError("m54.sale.record.overrideReasonRequired");

    const computedTotal = saleLines.reduce((sum, l) => sum + l.quantity * l.unitPrice, 0);
    const sale = {
      campusId: effectiveCampusId,
      buyerKind: selectedCard ? selectedCard.holderKind : "guest",
      buyerRefId: selectedCard ? selectedCard.holderRefId : null,
      lines: saleLines,
      total: computedTotal,
      currency,
      payment: effectivePayment,
      deviceId,
      ...(preOrderId ? { preOrderId } : {}),
    };
    const key = JSON.stringify(sale);
    if (attempt.current.sale !== key)
      attempt.current = { sale: key, clientId: globalThis.crypto.randomUUID() };
    const parsed = PosSaleInputSchema.safeParse({
      ...sale,
      at: new Date().toISOString(),
      clientId: attempt.current.clientId,
      overrideReason: allergyPrompt ? trimmedReason : null,
    });
    if (!parsed.success) return setSubmitError("m54.action.invalid");

    setLineError(null);
    setReasonError(null);
    setSubmitError(null);
    try {
      const result = await recordSale.mutateAsync(parsed.data);
      onClose();
      onNotice(result.queued ? "m54.sale.queued" : "m54.sale.recorded");
    } catch (err) {
      if (isAllergyCheckConflict(err)) {
        setAllergyPrompt(true);
        setSubmitError(null);
      } else {
        clearConfirmation();
        setSubmitError(saleErrorKey(err, preOrderId !== ""));
      }
    }
  }

  return (
    <form noValidate onSubmit={(event) => void handleSubmit(event)} className="space-y-3">
      {canReadWallet && <ActiveCardsLoader onCards={setCards} />}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Select
          label={t("m54.sale.record.campus")}
          options={campusOptions}
          value={effectiveCampusId}
          required
          className="min-h-11"
          onChange={(e) => (setCampusId(e.target.value), setSubmitError(null))}
        />
        <Select
          label={t("m54.sale.record.buyer")}
          options={buyerOptions}
          value={selectedCard?.id ?? "guest"}
          className="min-h-11"
          onChange={(e) => {
            const next = e.target.value;
            setBuyerChoice(next);
            if (next === "guest") setPayment("cash");
            clearConfirmation();
          }}
        >
          {search.named && search.cards.map((c) => <NamedCardOption key={c.id} card={c} />)}
        </Select>
      </div>
      {canReadWallet && (
        <CardDigitsInput
          search={search}
          onChange={() => {
            setBuyerChoice("");
            clearConfirmation();
          }}
        />
      )}
      {online && mayReadPreOrders && selectedCard?.holderKind === "learner" && (
        <PreOrderPicker
          key={`${selectedCard.id}:${effectiveCampusId}`}
          holderProfileId={selectedCard.holderRefId}
          campusId={effectiveCampusId}
          value={preOrderId}
          onChange={setPreOrderId}
        />
      )}
      <Select
        label={t("m54.sale.record.payment")}
        options={paymentOptions}
        value={effectivePayment}
        className="min-h-11"
        onChange={(e) => (setPayment(e.target.value as PosPayment), setSubmitError(null))}
      />
      <fieldset className="space-y-2">
        <legend className="text-body-sm font-medium text-text-primary">
          {t("m54.sale.record.lines")}
        </legend>
        {resolvedLines.map((line) => (
          <div key={line.key} className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_6rem_auto]">
            <Select
              label={t("m54.sale.record.item")}
              options={itemOptions}
              value={line.itemId}
              className="min-h-11"
              onChange={(e) => updateLine(line.key, { itemId: e.target.value })}
            />
            <Input
              type="number"
              min={1}
              max={20}
              label={t("m54.sale.record.quantity")}
              value={line.quantity}
              className="min-h-11"
              onChange={(e) => updateLine(line.key, { quantity: e.target.value })}
            />
            {lines.length > 1 && (
              <Button
                variant="secondary"
                className="min-h-11 self-end"
                onClick={() => {
                  setLines((prev) => prev.filter((row) => row.key !== line.key));
                  clearConfirmation();
                }}
              >
                {t("m54.sale.record.removeLine")}
              </Button>
            )}
          </div>
        ))}
        {lines.length < 20 && activeItems.length > 0 && (
          <Button
            variant="secondary"
            className="min-h-11"
            onClick={() => {
              setLines((prev) => [...prev, { key: nextKey, itemId: "", quantity: "1" }]);
              setNextKey((value) => value + 1);
              clearConfirmation();
            }}
          >
            {t("m54.sale.record.addLine")}
          </Button>
        )}
        {lineError && <p className="text-body-sm text-danger-text">{t(lineError)}</p>}
      </fieldset>
      <p className="text-body font-semibold text-text-primary">
        {t("m54.sale.record.total", { amount: formatMoney(total, currency, safeLocale) })}
      </p>
      {allergyPrompt && (
        <div className="space-y-2 rounded-md border border-border-strong p-3">
          <p className="text-body-sm font-medium text-text-primary">
            {t("m54.sale.record.allergyPrompt")}
          </p>
          <Textarea
            label={t("m54.sale.record.overrideReason")}
            value={overrideReason}
            required
            maxLength={300}
            onChange={(e) => (
              setOverrideReason(e.target.value),
              setReasonError(null),
              setSubmitError(null)
            )}
            {...(reasonError ? { error: t(reasonError) } : {})}
          />
        </div>
      )}
      {deviceId === null && (
        <p className="text-body-sm text-text-secondary">{t("m54.sale.record.deviceRequired")}</p>
      )}
      {submitError && (
        <p role="alert" className="text-body-sm text-danger-text">
          {t(submitError)}
        </p>
      )}
      <DialogFooter
        busy={recordSale.isPending}
        disabled={deviceId === null || activeItems.length === 0}
        cancelLabel={t("common.cancel")}
        submitLabel={
          recordSale.isPending
            ? t("m54.action.saving")
            : t(allergyPrompt ? "m54.sale.record.overrideSubmit" : "m54.sale.record.submit")
        }
        onCancel={onClose}
      />
    </form>
  );
}

/** L3 offline-capable canteen till sale modal (`m54.pos.sell`). Sends only through the outbox hook. */
export function TillSaleForm({
  record,
  onNotice,
}: {
  readonly record: PosSaleMutation;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const canSell = useM54Permission("m54.pos.sell");
  const canReadWallet = useM54Permission("m56.wallet.read");
  const deviceId = useThisDeviceId();
  const [open, setOpen] = useState(false);
  if (!canSell) return null;

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Modal
        open={open}
        onOpenChange={setOpen}
        trigger={
          <Button variant="primary" className="min-h-11" disabled={deviceId === null}>
            {t("m54.sale.record.open")}
          </Button>
        }
        title={t("m54.sale.record.title")}
        description={t("m54.sale.record.description")}
      >
        {open && (
          <TillSaleFields
            deviceId={deviceId}
            canReadWallet={canReadWallet}
            recordSale={record}
            onClose={() => setOpen(false)}
            onNotice={onNotice}
          />
        )}
      </Modal>
      {deviceId === null && (
        <p className="text-body-sm text-text-secondary">{t("m54.sale.record.deviceRequired")}</p>
      )}
    </div>
  );
}
