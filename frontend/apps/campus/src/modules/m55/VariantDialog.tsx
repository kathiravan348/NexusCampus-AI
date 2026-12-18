import { ShopVariantInputSchema, type ShopVariant } from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useCreateShopVariant, useLocaleSettings, useUpdateShopVariant } from "@nexus/services";
import { Button, Input, Modal, Switch } from "@nexus/ui-core";
import { useState, type FormEvent } from "react";
import { useOnline } from "../../app/RouteGuard";
import {
  isConflictError,
  m55ErrorKey,
  minorToMajorInput,
  parseMajorUnits,
  serverFieldPaths,
  useM55Permission,
} from "./actionError";

type FieldName = "label" | "sku" | "price";
type FieldErrors = Partial<Record<FieldName, MessageKey>>;

const FIELD_KEYS: Readonly<Record<FieldName, MessageKey>> = {
  label: "m55.variant.form.labelRequired",
  sku: "m55.variant.form.skuInvalid",
  price: "m55.variant.form.priceInvalid",
};

function mapIssues(paths: Iterable<string>): FieldErrors {
  const next: FieldErrors = {};
  for (const path of paths) {
    if (path in FIELD_KEYS) next[path as FieldName] = FIELD_KEYS[path as FieldName];
  }
  return next;
}

function VariantForm({
  productId,
  variant,
  onClose,
  onSuccess,
}: {
  readonly productId: string;
  readonly variant?: ShopVariant;
  readonly onClose: () => void;
  readonly onSuccess: () => void;
}) {
  const t = useText();
  const online = useOnline();
  const settings = useLocaleSettings();
  const createVariant = useCreateShopVariant();
  const updateVariant = useUpdateShopVariant();
  const pending = createVariant.isPending || updateVariant.isPending;

  const isEdit = variant !== undefined;
  const currency = variant?.currency ?? settings.data?.currency ?? "USD";

  const [label, setLabel] = useState(variant?.label ?? "");
  const [sku, setSku] = useState(variant?.sku ?? "");
  const [priceText, setPriceText] = useState(
    variant ? minorToMajorInput(variant.price, variant.currency) : "",
  );
  const [active, setActive] = useState(variant?.active ?? true);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [submitError, setSubmitError] = useState<MessageKey | null>(null);

  const clear = (field: FieldName) => {
    setFieldErrors((prev) => ({ ...prev, [field]: undefined }));
    setSubmitError(null);
  };

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!online) {
      setSubmitError("m55.action.offline");
      return;
    }

    const minor = parseMajorUnits(priceText, currency);
    const errors: FieldErrors = {};
    if (!label.trim()) errors.label = "m55.variant.form.labelRequired";
    if (!isEdit && !/^[A-Z0-9][A-Z0-9-]{0,31}$/.test(sku.trim().toUpperCase())) {
      errors.sku = "m55.variant.form.skuInvalid";
    }
    if (minor === null || minor < 0) errors.price = "m55.variant.form.priceInvalid";
    if (Object.keys(errors).length > 0 || minor === null) {
      setFieldErrors(errors);
      setSubmitError(null);
      return;
    }

    setFieldErrors({});
    setSubmitError(null);
    try {
      if (isEdit) {
        await updateVariant.mutateAsync({
          variantId: variant.id,
          input: { label: label.trim(), price: minor, active },
        });
      } else {
        const parsed = ShopVariantInputSchema.safeParse({
          label: label.trim(),
          sku: sku.trim().toUpperCase(),
          price: minor,
          currency,
          stockItemId: null,
          active,
        });
        if (!parsed.success) {
          const mapped = mapIssues(parsed.error.issues.map((issue) => String(issue.path[0] ?? "")));
          setFieldErrors(mapped);
          setSubmitError(Object.keys(mapped).length > 0 ? null : "m55.action.invalid");
          return;
        }
        await createVariant.mutateAsync({ productId, input: parsed.data });
      }
      onClose();
      onSuccess();
    } catch (err) {
      if (!isEdit && isConflictError(err)) {
        setFieldErrors({ sku: "m55.variant.form.skuDuplicate" });
        setSubmitError(null);
        return;
      }
      const mapped = mapIssues(serverFieldPaths(err));
      if (Object.keys(mapped).length > 0) {
        setFieldErrors(mapped);
        setSubmitError(null);
      } else {
        setSubmitError(m55ErrorKey(err));
      }
    }
  }

  return (
    <form noValidate onSubmit={(event) => void handleSubmit(event)} className="space-y-3">
      <Input
        type="text"
        label={t("m55.variant.form.label")}
        value={label}
        required
        maxLength={40}
        className="min-h-11"
        onChange={(event) => {
          setLabel(event.target.value);
          clear("label");
        }}
        {...(fieldErrors.label ? { error: t(fieldErrors.label) } : {})}
      />
      {!isEdit && (
        <Input
          type="text"
          label={t("m55.variant.form.sku")}
          description={t("m55.variant.form.skuHint")}
          value={sku}
          required
          maxLength={32}
          className="min-h-11"
          onChange={(event) => {
            setSku(event.target.value);
            clear("sku");
          }}
          {...(fieldErrors.sku ? { error: t(fieldErrors.sku) } : {})}
        />
      )}
      <Input
        type="text"
        inputMode="decimal"
        label={t("m55.variant.form.price", { currency })}
        description={t("m55.variant.form.priceHint")}
        value={priceText}
        required
        className="min-h-11"
        onChange={(event) => {
          setPriceText(event.target.value);
          clear("price");
        }}
        {...(fieldErrors.price ? { error: t(fieldErrors.price) } : {})}
      />
      <div className="flex min-h-11 items-center">
        <Switch label={t("m55.form.active")} checked={active} onCheckedChange={setActive} />
      </div>
      {!online && <p className="text-body-sm text-text-secondary">{t("m55.action.offline")}</p>}
      {submitError && (
        <p role="alert" className="text-body-sm text-danger-text">
          {t(submitError)}
        </p>
      )}
      <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
        <Button variant="secondary" className="min-h-11" disabled={pending} onClick={onClose}>
          {t("common.cancel")}
        </Button>
        <Button type="submit" variant="primary" className="min-h-11" disabled={!online || pending}>
          {pending ? t("m55.action.saving") : t("m55.variant.form.save")}
        </Button>
      </div>
    </form>
  );
}

/** Online-only add / edit variant modal (`m55.store.manage`). Never echoes price or label in notices. */
export function VariantDialog({
  productId,
  variant,
  onNotice,
}: {
  readonly productId: string;
  readonly variant?: ShopVariant;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const online = useOnline();
  const canManage = useM55Permission("m55.store.manage");
  const [open, setOpen] = useState(false);

  if (!canManage) return null;

  const isEdit = variant !== undefined;

  return (
    <Modal
      open={open}
      onOpenChange={setOpen}
      trigger={
        <Button type="button" variant="secondary" size="sm" className="min-h-11" disabled={!online}>
          {t(isEdit ? "m55.variant.edit.open" : "m55.variant.add.open")}
        </Button>
      }
      title={t(isEdit ? "m55.variant.edit.title" : "m55.variant.add.title")}
      description={t(isEdit ? "m55.variant.edit.description" : "m55.variant.add.description")}
    >
      {open && (
        <VariantForm
          productId={productId}
          {...(variant ? { variant } : {})}
          onClose={() => setOpen(false)}
          onSuccess={() => onNotice(isEdit ? "m55.variant.updated" : "m55.variant.created")}
        />
      )}
    </Modal>
  );
}
