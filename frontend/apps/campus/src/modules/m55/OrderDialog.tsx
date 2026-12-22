import {
  ShopOrderInputSchema,
  ShopOrderPaymentSchema,
  type ShopOrderPayment,
  type ShopVariant,
} from "@nexus/contracts";
import { formatMoney, isPseudoLocale, SOURCE_LOCALE, useText, type MessageKey } from "@nexus/i18n";
import {
  useLearners,
  usePeople,
  usePlaceShopOrder,
  useShopProducts,
  useShopVariants,
  useTenant,
} from "@nexus/services";
import { Button, Input, Modal, Select } from "@nexus/ui-core";
import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { useOnline } from "../../app/RouteGuard";
import { useRuntime } from "../../app/TenantRuntime";
import { camel } from "../m38/SupportPlanList";
import {
  m55ErrorKey,
  serverFieldPaths,
  spendingLimitKey,
  spendingLimitReason,
  useM55Permission,
} from "./actionError";

export interface CatalogVariant {
  readonly variant: ShopVariant;
  readonly productName: string;
  readonly campusId: string | null;
}

function VariantBatchLoader({
  productId,
  onLoaded,
}: {
  readonly productId: string;
  readonly onLoaded: (productId: string, variants: readonly ShopVariant[]) => void;
}) {
  const variants = useShopVariants(productId);
  useEffect(() => {
    if (variants.data?.items) onLoaded(productId, variants.data.items);
  }, [productId, variants.data?.items, onLoaded]);
  return null;
}

/** Loads active variants across active products only when mounted (inside an open dialog). */
export function CatalogVariantsLoader({
  onChange,
}: {
  readonly onChange: (items: readonly CatalogVariant[]) => void;
}) {
  const products = useShopProducts({ active: true });
  const [byProduct, setByProduct] = useState<Readonly<Record<string, readonly ShopVariant[]>>>({});
  const onLoaded = useCallback((productId: string, list: readonly ShopVariant[]) => {
    setByProduct((prev) => (prev[productId] === list ? prev : { ...prev, [productId]: list }));
  }, []);

  const items = useMemo(() => {
    const out: CatalogVariant[] = [];
    for (const product of products.data?.items ?? []) {
      for (const variant of byProduct[product.id] ?? []) {
        if (variant.active)
          out.push({ variant, productName: product.name, campusId: product.campusId });
      }
    }
    return out;
  }, [products.data, byProduct]);

  useEffect(() => {
    onChange(items);
  }, [items, onChange]);

  return (
    <>
      {(products.data?.items ?? []).map((product) => (
        <VariantBatchLoader key={product.id} productId={product.id} onLoaded={onLoaded} />
      ))}
    </>
  );
}

interface DraftLine {
  readonly id: number;
  readonly variantId: string;
  readonly quantity: string;
}

type FieldName = "campusId" | "learnerId" | "lines" | "providerReference";
type FieldErrors = Partial<Record<FieldName, MessageKey>>;

function OrderForm({
  canManage,
  onClose,
  onSuccess,
}: {
  readonly canManage: boolean;
  readonly onClose: () => void;
  readonly onSuccess: () => void;
}) {
  const t = useText();
  const online = useOnline();
  const { locale } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const tenant = useTenant();
  const learners = useLearners();
  const people = usePeople();
  const placeOrder = usePlaceShopOrder();

  const campuses = useMemo(() => tenant.data?.campuses ?? [], [tenant.data]);
  const [catalog, setCatalog] = useState<readonly CatalogVariant[]>([]);
  const [campusId, setCampusId] = useState("");
  const [learnerId, setLearnerId] = useState<string | null>(null);
  const [lines, setLines] = useState<readonly DraftLine[]>([
    { id: 1, variantId: "", quantity: "1" },
  ]);
  const [nextId, setNextId] = useState(2);
  const [payment, setPayment] = useState<ShopOrderPayment>("wallet");
  const [providerReference, setProviderReference] = useState("");
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [submitError, setSubmitError] = useState<MessageKey | null>(null);

  const effectiveCampusId = campusId || campuses[0]?.id || "";
  const learnerOptions = useMemo(() => {
    const byPerson = new Map(
      (people.data?.items ?? []).map((p) => [p.id, p.preferredName ?? p.legalName]),
    );
    const list = (learners.data?.items ?? []).map((l) => ({
      value: l.id,
      label: byPerson.get(l.personId) ?? t("m61.patient.learner"),
    }));
    return canManage ? [...list, { value: "", label: t("m55.order.form.staffOrder") }] : list;
  }, [learners.data, people.data, canManage, t]);

  const effectiveLearnerId = learnerId ?? learnerOptions[0]?.value ?? "";
  const availableVariants = useMemo(
    () => catalog.filter((item) => item.campusId === null || item.campusId === effectiveCampusId),
    [catalog, effectiveCampusId],
  );
  const variantById = useMemo(
    () => new Map(availableVariants.map((item) => [item.variant.id, item])),
    [availableVariants],
  );
  const variantOptions = availableVariants.map((item) => ({
    value: item.variant.id,
    label: `${item.productName} — ${item.variant.label} (${formatMoney(item.variant.price, item.variant.currency, safeLocale)})`,
  }));
  const paymentOptions = ShopOrderPaymentSchema.options
    .filter((value) => effectiveLearnerId !== "" || value !== "wallet")
    .map((value) => ({ value, label: t(`m55.order.payment.${camel(value)}`) }));
  const effectivePayment: ShopOrderPayment =
    effectiveLearnerId === "" && payment === "wallet" ? "cash_on_collection" : payment;

  const orderTotal = useMemo(() => {
    let sum = 0;
    let currency: string | null = null;
    for (const line of lines) {
      const picked = variantById.get(line.variantId || availableVariants[0]?.variant.id || "");
      const qty = /^\d+$/.test(line.quantity.trim()) ? Number(line.quantity.trim()) : 0;
      if (picked && qty > 0) {
        sum += picked.variant.price * qty;
        currency ??= picked.variant.currency;
      }
    }
    return currency ? formatMoney(sum, currency, safeLocale) : null;
  }, [lines, variantById, availableVariants, safeLocale]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!online) return setSubmitError("m55.action.offline");

    const errors: FieldErrors = {};
    if (!effectiveCampusId) errors.campusId = "m55.order.form.campusRequired";
    if (!canManage && !effectiveLearnerId) errors.learnerId = "m55.order.form.learnerRequired";
    const builtLines: { variantId: string; quantity: number }[] = [];
    for (const line of lines) {
      const vId = line.variantId || availableVariants[0]?.variant.id || "";
      const qty = /^\d+$/.test(line.quantity.trim()) ? Number(line.quantity.trim()) : NaN;
      if (!vId || !Number.isInteger(qty) || qty < 1 || qty > 20) {
        errors.lines = "m55.order.form.linesInvalid";
        break;
      }
      builtLines.push({ variantId: vId, quantity: qty });
    }
    if (effectivePayment === "online" && !providerReference.trim()) {
      errors.providerReference = "m55.order.form.referenceRequired";
    }
    if (Object.keys(errors).length > 0) return (setFieldErrors(errors), setSubmitError(null));

    const parsed = ShopOrderInputSchema.safeParse({
      campusId: effectiveCampusId,
      learnerId: effectiveLearnerId === "" ? null : effectiveLearnerId,
      lines: builtLines,
      payment: effectivePayment,
      providerReference: effectivePayment === "online" ? providerReference.trim() : null,
    });
    if (!parsed.success) {
      const paths = new Set(parsed.error.issues.map((i) => String(i.path[0] ?? "")));
      const next: FieldErrors = {};
      if (paths.has("providerReference"))
        next.providerReference = "m55.order.form.referenceRequired";
      if (paths.has("lines")) next.lines = "m55.order.form.linesInvalid";
      setFieldErrors(next);
      setSubmitError(Object.keys(next).length > 0 ? null : "m55.action.invalid");
      return;
    }

    setFieldErrors({});
    setSubmitError(null);
    try {
      await placeOrder.mutateAsync(parsed.data);
      onClose();
      onSuccess();
    } catch (err) {
      const limit = spendingLimitReason(err);
      if (limit) return setSubmitError(spendingLimitKey(limit));
      const paths = serverFieldPaths(err);
      const next: FieldErrors = {};
      if (paths.has("providerReference"))
        next.providerReference = "m55.order.form.referenceRequired";
      if (paths.has("lines")) next.lines = "m55.order.form.linesInvalid";
      if (Object.keys(next).length > 0) return (setFieldErrors(next), setSubmitError(null));
      setSubmitError(m55ErrorKey(err));
    }
  }

  return (
    <form noValidate onSubmit={(event) => void handleSubmit(event)} className="space-y-3">
      <CatalogVariantsLoader onChange={setCatalog} />
      <Select
        label={t("m55.order.form.campus")}
        options={campuses.map((c) => ({ value: c.id, label: c.name }))}
        value={effectiveCampusId}
        className="min-h-11"
        onChange={(e) => (
          setCampusId(e.target.value),
          setFieldErrors((p) => ({ ...p, campusId: undefined }))
        )}
        {...(fieldErrors.campusId ? { error: t(fieldErrors.campusId) } : {})}
      />
      <Select
        label={t("m55.order.form.learner")}
        options={learnerOptions}
        value={effectiveLearnerId}
        className="min-h-11"
        onChange={(e) => (
          setLearnerId(e.target.value),
          setFieldErrors((p) => ({ ...p, learnerId: undefined }))
        )}
        {...(fieldErrors.learnerId ? { error: t(fieldErrors.learnerId) } : {})}
      />
      <div className="space-y-2">
        <p className="text-body-sm font-medium text-text-primary">{t("m55.order.form.items")}</p>
        {lines.map((line, index) => {
          const pickedId = line.variantId || availableVariants[0]?.variant.id || "";
          const picked = variantById.get(pickedId);
          const qty = /^\d+$/.test(line.quantity.trim()) ? Number(line.quantity.trim()) : 0;
          const lineTotal =
            picked && qty > 0
              ? formatMoney(picked.variant.price * qty, picked.variant.currency, safeLocale)
              : null;
          return (
            <div key={line.id} className="space-y-2 rounded-md border border-border-default p-2">
              <Select
                label={t("m55.order.form.variant", { index: index + 1 })}
                options={variantOptions}
                value={pickedId}
                className="min-h-11"
                onChange={(e) =>
                  setLines((prev) =>
                    prev.map((r) => (r.id === line.id ? { ...r, variantId: e.target.value } : r)),
                  )
                }
              />
              <div className="flex flex-wrap items-end justify-between gap-2">
                <div className="w-28">
                  <Input
                    type="text"
                    inputMode="numeric"
                    label={t("m55.order.form.quantity")}
                    value={line.quantity}
                    className="min-h-11"
                    onChange={(e) =>
                      setLines((prev) =>
                        prev.map((r) =>
                          r.id === line.id ? { ...r, quantity: e.target.value } : r,
                        ),
                      )
                    }
                  />
                </div>
                {lineTotal && (
                  <p className="text-body-sm font-medium text-text-primary">
                    {t("m55.order.form.lineTotal", { amount: lineTotal })}
                  </p>
                )}
                {lines.length > 1 && (
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    className="min-h-11"
                    onClick={() => setLines((p) => p.filter((r) => r.id !== line.id))}
                  >
                    {t("m55.order.form.removeLine")}
                  </Button>
                )}
              </div>
            </div>
          );
        })}
        {fieldErrors.lines && (
          <p role="alert" className="text-body-sm text-danger-text">
            {t(fieldErrors.lines)}
          </p>
        )}
        <Button
          type="button"
          variant="secondary"
          size="sm"
          className="min-h-11"
          disabled={lines.length >= 30 || availableVariants.length === 0}
          onClick={() => (
            setLines((p) => [...p, { id: nextId, variantId: "", quantity: "1" }]),
            setNextId((n) => n + 1)
          )}
        >
          {t("m55.order.form.addLine")}
        </Button>
        {orderTotal && (
          <p className="text-body-sm font-semibold text-text-primary">
            {t("m55.order.form.total", { amount: orderTotal })}
          </p>
        )}
      </div>
      <Select
        label={t("m55.order.form.payment")}
        options={paymentOptions}
        value={effectivePayment}
        className="min-h-11"
        onChange={(e) => (
          setPayment(e.target.value as ShopOrderPayment),
          setFieldErrors((p) => ({ ...p, providerReference: undefined })),
          setSubmitError(null)
        )}
      />
      {effectivePayment === "online" && (
        <Input
          type="text"
          label={t("m55.order.form.reference")}
          description={t("m55.order.form.referenceHint")}
          value={providerReference}
          required
          maxLength={100}
          className="min-h-11"
          onChange={(e) => (
            setProviderReference(e.target.value),
            setFieldErrors((p) => ({ ...p, providerReference: undefined }))
          )}
          {...(fieldErrors.providerReference ? { error: t(fieldErrors.providerReference) } : {})}
        />
      )}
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
          disabled={placeOrder.isPending}
          onClick={onClose}
        >
          {t("common.cancel")}
        </Button>
        <Button
          type="submit"
          variant="primary"
          className="min-h-11"
          disabled={!online || placeOrder.isPending || availableVariants.length === 0}
        >
          {placeOrder.isPending ? t("m55.action.saving") : t("m55.order.place.submit")}
        </Button>
      </div>
    </form>
  );
}

/** Online-only place order modal (`m55.order.create` or `m55.store.manage`). Never echoes amounts or references. */
export function OrderDialog({ onNotice }: { readonly onNotice: (key: MessageKey) => void }) {
  const t = useText();
  const online = useOnline();
  const canOrder = useM55Permission("m55.order.create");
  const canManage = useM55Permission("m55.store.manage");
  const [open, setOpen] = useState(false);

  if (!canOrder && !canManage) return null;

  return (
    <Modal
      open={open}
      onOpenChange={setOpen}
      trigger={
        <Button type="button" variant="primary" className="min-h-11" disabled={!online}>
          {t("m55.order.place.open")}
        </Button>
      }
      title={t("m55.order.place.title")}
      description={t("m55.order.place.description")}
    >
      {open && (
        <OrderForm
          canManage={canManage}
          onClose={() => setOpen(false)}
          onSuccess={() => onNotice("m55.order.placed")}
        />
      )}
    </Modal>
  );
}
