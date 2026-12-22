import { ShopSaleInputSchema, ShopSaleSchema, type ShopSale } from "@nexus/contracts";
import {
  formatDateTime,
  formatMoney,
  isPseudoLocale,
  SOURCE_LOCALE,
  useText,
  type MessageKey,
} from "@nexus/i18n";
import {
  useLearners,
  usePeople,
  useRecordShopSale,
  useTenant,
  useThisDeviceId,
  useWallets,
} from "@nexus/services";
import { Button, Input, Modal, Select } from "@nexus/ui-core";
import { useMemo, useState, type FormEvent } from "react";
import { useRuntime } from "../../app/TenantRuntime";
import { camel } from "../m38/SupportPlanList";
import {
  m55ErrorKey,
  serverFieldPaths,
  spendingLimitKey,
  spendingLimitReason,
  useM55Permission,
} from "./actionError";
import { CatalogVariantsLoader, type CatalogVariant } from "./OrderDialog";

type SaleKind = ShopSale["kind"];
type SalePayment = ShopSale["payment"];
type FieldName = "campusId" | "returnsSaleId" | "walletId" | "lines";
type FieldErrors = Partial<Record<FieldName, MessageKey>>;

function WalletSelect({
  value,
  error,
  onChange,
}: {
  readonly value: string;
  readonly error: MessageKey | undefined;
  readonly onChange: (next: string) => void;
}) {
  const t = useText();
  const wallets = useWallets({ status: "active" });
  const learners = useLearners();
  const people = usePeople();

  const options = useMemo(() => {
    const byPerson = new Map(
      (people.data?.items ?? []).map((p) => [p.id, p.preferredName ?? p.legalName]),
    );
    const byProfile = new Map<string, string>();
    for (const l of learners.data?.items ?? []) {
      const name = byPerson.get(l.personId);
      if (name) byProfile.set(l.roleProfileId, name);
    }
    return (wallets.data?.items ?? []).map((w) => ({
      value: w.id,
      label:
        w.holderKind === "staff"
          ? t("m61.patient.staff")
          : (byProfile.get(w.holderRefId) ?? t("m61.patient.learner")),
    }));
  }, [wallets.data, learners.data, people.data, t]);

  return (
    <Select
      label={t("m55.till.wallet")}
      placeholder={t("m55.till.walletPlaceholder")}
      options={options}
      value={value}
      required
      className="min-h-11"
      onChange={(event) => onChange(event.target.value)}
      {...(error ? { error: t(error) } : {})}
    />
  );
}

function TillSaleFields({
  sales,
  deviceId,
  canReadWallets,
  recordSale,
  onClose,
  onNotice,
}: {
  readonly sales: readonly ShopSale[];
  readonly deviceId: string;
  readonly canReadWallets: boolean;
  readonly recordSale: ReturnType<typeof useRecordShopSale>;
  readonly onClose: () => void;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const tenant = useTenant();
  const campuses = useMemo(() => tenant.data?.campuses ?? [], [tenant.data]);
  const returnableSales = useMemo(() => sales.filter((s) => s.kind === "sale"), [sales]);

  const [catalog, setCatalog] = useState<readonly CatalogVariant[]>([]);
  const [kind, setKind] = useState<SaleKind>("sale");
  const [campusId, setCampusId] = useState("");
  const [returnsSaleId, setReturnsSaleId] = useState(returnableSales[0]?.id ?? "");
  const [variantId, setVariantId] = useState("");
  const [quantity, setQuantity] = useState("1");
  const [payment, setPayment] = useState<SalePayment>("cash");
  const [walletId, setWalletId] = useState("");
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [submitError, setSubmitError] = useState<MessageKey | null>(null);

  const selectedOriginal = useMemo(
    () => returnableSales.find((s) => s.id === returnsSaleId) ?? null,
    [returnableSales, returnsSaleId],
  );
  const catalogById = useMemo(
    () => new Map(catalog.map((item) => [item.variant.id, item])),
    [catalog],
  );

  const effectiveCampusId =
    kind === "return" ? (selectedOriginal?.campusId ?? "") : campusId || campuses[0]?.id || "";
  const effectivePayment: SalePayment =
    kind === "return" ? (selectedOriginal?.payment ?? "cash") : canReadWallets ? payment : "cash";

  const lineOptions = useMemo(() => {
    if (kind === "return") {
      return (selectedOriginal?.lines ?? []).map((line) => {
        const entry = catalogById.get(line.variantId);
        const name = entry
          ? `${entry.productName} — ${entry.variant.label}`
          : t("m55.variant.unknown");
        const cur = selectedOriginal?.currency ?? "USD";
        return {
          value: line.variantId,
          unitPrice: line.unitPrice,
          currency: cur,
          label: `${name} (${formatMoney(line.unitPrice, cur, safeLocale)})`,
        };
      });
    }
    return catalog.map((item) => ({
      value: item.variant.id,
      unitPrice: item.variant.price,
      currency: item.variant.currency,
      label: `${item.productName} — ${item.variant.label} (${formatMoney(item.variant.price, item.variant.currency, safeLocale)})`,
    }));
  }, [kind, selectedOriginal, catalog, catalogById, safeLocale, t]);

  const effectiveVariantId = lineOptions.some((o) => o.value === variantId)
    ? variantId
    : (lineOptions[0]?.value ?? "");
  const pickedOption = lineOptions.find((o) => o.value === effectiveVariantId) ?? null;
  const qtyNum = /^\d+$/.test(quantity.trim()) ? Number(quantity.trim()) : 0;
  const signedQty = kind === "return" ? -qtyNum : qtyNum;
  const totalMinor = pickedOption && qtyNum > 0 ? signedQty * pickedOption.unitPrice : null;

  const kindOptions = ShopSaleSchema.shape.kind.options.map((value) => ({
    value,
    label: t(`m55.sale.kind.${camel(value)}`),
  }));
  const paymentOptions = (canReadWallets ? (["cash", "wallet"] as const) : (["cash"] as const)).map(
    (value) => ({ value, label: t(`m55.sale.payment.${camel(value)}`) }),
  );
  const salePickerOptions = returnableSales.map((s) => ({
    value: s.id,
    label: `${formatDateTime(s.at, { locale: safeLocale, timeZone })} — ${formatMoney(s.total, s.currency, safeLocale)} (${t(`m55.sale.payment.${camel(s.payment)}`)})`,
  }));

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const errors: FieldErrors = {};
    if (!effectiveCampusId) errors.campusId = "m55.order.form.campusRequired";
    if (kind === "return" && !selectedOriginal) errors.returnsSaleId = "m55.till.saleRequired";
    if (!pickedOption || !Number.isInteger(qtyNum) || qtyNum < 1 || qtyNum > 20) {
      errors.lines = "m55.order.form.linesInvalid";
    }
    if (effectivePayment === "wallet" && !walletId) errors.walletId = "m55.till.walletRequired";
    if (Object.keys(errors).length > 0 || !pickedOption) {
      return (setFieldErrors(errors), setSubmitError(null));
    }

    const parsed = ShopSaleInputSchema.safeParse({
      campusId: effectiveCampusId,
      kind,
      returnsSaleId: kind === "return" ? (selectedOriginal?.id ?? null) : null,
      lines: [
        { variantId: pickedOption.value, quantity: signedQty, unitPrice: pickedOption.unitPrice },
      ],
      total: signedQty * pickedOption.unitPrice,
      currency: pickedOption.currency,
      payment: effectivePayment,
      walletId: effectivePayment === "wallet" ? walletId : null,
      at: new Date().toISOString(),
      clientId: globalThis.crypto.randomUUID(),
      deviceId,
    });
    if (!parsed.success) return setSubmitError("m55.action.invalid");

    setFieldErrors({});
    setSubmitError(null);
    try {
      const outcome = await recordSale.mutateAsync(parsed.data);
      onClose();
      onNotice(
        outcome.queued
          ? "m55.till.queued"
          : kind === "return"
            ? "m55.till.returnRecorded"
            : "m55.till.saleRecorded",
      );
    } catch (err) {
      const limit = spendingLimitReason(err);
      if (limit) return setSubmitError(spendingLimitKey(limit));
      const paths = serverFieldPaths(err);
      const next: FieldErrors = {};
      if (paths.has("walletId")) next.walletId = "m55.till.walletRequired";
      if (paths.has("lines")) next.lines = "m55.order.form.linesInvalid";
      if (Object.keys(next).length > 0) return (setFieldErrors(next), setSubmitError(null));
      setSubmitError(m55ErrorKey(err, { allowOffline: true }));
    }
  }

  return (
    <form noValidate onSubmit={(event) => void handleSubmit(event)} className="space-y-3">
      <CatalogVariantsLoader onChange={setCatalog} />
      <Select
        label={t("m55.filter.kind")}
        options={kindOptions}
        value={kind}
        className="min-h-11"
        onChange={(e) => (
          setKind(e.target.value as SaleKind),
          setVariantId(""),
          setFieldErrors({}),
          setSubmitError(null)
        )}
      />
      {kind === "return" ? (
        returnableSales.length === 0 ? (
          <p className="text-body-sm text-text-secondary">{t("m55.till.noSalesToReturn")}</p>
        ) : (
          <Select
            label={t("m55.till.originalSale")}
            options={salePickerOptions}
            value={returnsSaleId}
            className="min-h-11"
            onChange={(e) => (setReturnsSaleId(e.target.value), setVariantId(""))}
            {...(fieldErrors.returnsSaleId ? { error: t(fieldErrors.returnsSaleId) } : {})}
          />
        )
      ) : (
        <Select
          label={t("m55.order.form.campus")}
          options={campuses.map((c) => ({ value: c.id, label: c.name }))}
          value={effectiveCampusId}
          className="min-h-11"
          onChange={(e) => setCampusId(e.target.value)}
          {...(fieldErrors.campusId ? { error: t(fieldErrors.campusId) } : {})}
        />
      )}
      <Select
        label={t("m55.till.variant")}
        options={lineOptions}
        value={effectiveVariantId}
        className="min-h-11"
        onChange={(e) => setVariantId(e.target.value)}
        {...(fieldErrors.lines ? { error: t(fieldErrors.lines) } : {})}
      />
      <Input
        type="text"
        inputMode="numeric"
        label={t("m55.order.form.quantity")}
        value={quantity}
        required
        className="min-h-11"
        onChange={(e) => setQuantity(e.target.value)}
      />
      {totalMinor !== null && pickedOption && (
        <p className="text-body-sm font-semibold text-text-primary">
          {t("m55.order.form.total", {
            amount: formatMoney(totalMinor, pickedOption.currency, safeLocale),
          })}
        </p>
      )}
      {kind === "sale" && (
        <Select
          label={t("m55.order.form.payment")}
          options={paymentOptions}
          value={effectivePayment}
          className="min-h-11"
          onChange={(e) => (
            setPayment(e.target.value as SalePayment),
            setFieldErrors((p) => ({ ...p, walletId: undefined }))
          )}
        />
      )}
      {effectivePayment === "wallet" && canReadWallets && (
        <WalletSelect value={walletId} error={fieldErrors.walletId} onChange={setWalletId} />
      )}
      {submitError && (
        <p role="alert" className="text-body-sm text-danger-text">
          {t(submitError)}
        </p>
      )}
      <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
        <Button
          variant="secondary"
          className="min-h-11"
          disabled={recordSale.isPending}
          onClick={onClose}
        >
          {t("common.cancel")}
        </Button>
        <Button
          type="submit"
          variant="primary"
          className="min-h-11"
          disabled={
            recordSale.isPending ||
            lineOptions.length === 0 ||
            (kind === "return" && returnableSales.length === 0)
          }
        >
          {recordSale.isPending ? t("m55.action.saving") : t("m55.till.submit")}
        </Button>
      </div>
    </form>
  );
}

/** L2 offline-capable till sale / return modal (`m55.pos.sell` only; writes go only through the outbox). */
export function TillSaleForm({
  sales,
  onNotice,
}: {
  readonly sales: readonly ShopSale[];
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const canSell = useM55Permission("m55.pos.sell");
  const canReadWallets = useM55Permission("m56.wallet.read");
  const deviceId = useThisDeviceId();
  const recordSale = useRecordShopSale();
  const [open, setOpen] = useState(false);

  if (!canSell) return null;

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Modal
        open={open}
        onOpenChange={setOpen}
        trigger={
          <Button type="button" variant="primary" className="min-h-11" disabled={deviceId === null}>
            {t("m55.till.open")}
          </Button>
        }
        title={t("m55.till.title")}
        description={t("m55.till.description")}
      >
        {open && deviceId !== null && (
          <TillSaleFields
            sales={sales}
            deviceId={deviceId}
            canReadWallets={canReadWallets}
            recordSale={recordSale}
            onClose={() => setOpen(false)}
            onNotice={onNotice}
          />
        )}
      </Modal>
      {deviceId === null && (
        <p className="text-body-sm text-text-secondary">{t("m55.till.deviceRequired")}</p>
      )}
    </div>
  );
}
