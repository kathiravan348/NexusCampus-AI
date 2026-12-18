import {
  AllergenTagSchema,
  DietTagSchema,
  MenuCategorySchema,
  MenuItemInputSchema,
  type AllergenTag,
  type DietTag,
  type MenuCategory,
  type MenuItem,
} from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useAddMenuItem, useLocaleSettings, useUpdateMenuItem } from "@nexus/services";
import { Button, Checkbox, Input, Modal, Select, Switch } from "@nexus/ui-core";
import { useState, type FormEvent } from "react";
import { useOnline } from "../../app/RouteGuard";
import { camel } from "../m38/SupportPlanList";
import {
  formatMinorInput,
  m54ErrorKey,
  parseMajorToMinor,
  serverFieldPaths,
  toggleValue,
  useM54Permission,
} from "./actionError";

type FieldName = "name" | "price";
type FieldErrors = Partial<Record<FieldName, MessageKey>>;

function MenuItemForm({
  item,
  onClose,
  onSuccess,
}: {
  readonly item?: MenuItem;
  readonly onClose: () => void;
  readonly onSuccess: (key: MessageKey) => void;
}) {
  const t = useText();
  const online = useOnline();
  const localeSettings = useLocaleSettings();
  const addItem = useAddMenuItem();
  const updateItem = useUpdateMenuItem();
  const currency = item?.currency ?? localeSettings.data?.currency ?? "USD";

  const [name, setName] = useState(item?.name ?? "");
  const [category, setCategory] = useState<MenuCategory>(item?.category ?? "main");
  const [priceText, setPriceText] = useState(item ? formatMinorInput(item.price, currency) : "");
  const [allergenTags, setAllergenTags] = useState<AllergenTag[]>(
    item ? [...item.allergenTags] : [],
  );
  const [dietTags, setDietTags] = useState<DietTag[]>(item ? [...item.dietTags] : []);
  const [active, setActive] = useState(item?.active ?? true);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [submitError, setSubmitError] = useState<MessageKey | null>(null);

  const busy = addItem.isPending || updateItem.isPending;
  const categoryOptions = MenuCategorySchema.options.map((value) => ({
    value,
    label: t(`m54.category.${camel(value)}`),
  }));

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!online) return setSubmitError("m54.action.offline");

    const errors: FieldErrors = {};
    if (!name.trim()) errors.name = "m54.item.nameRequired";
    const price = parseMajorToMinor(priceText, currency);
    if (price === null) errors.price = "m54.item.priceInvalid";
    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      setSubmitError(null);
      return;
    }

    const parsed = MenuItemInputSchema.safeParse({
      name: name.trim(),
      category,
      price: price!,
      currency,
      allergenTags,
      dietTags,
      active,
    });
    if (!parsed.success) {
      const paths = new Set(parsed.error.issues.map((issue) => String(issue.path[0] ?? "")));
      const next: FieldErrors = {};
      if (paths.has("name")) next.name = "m54.item.nameRequired";
      if (paths.has("price")) next.price = "m54.item.priceInvalid";
      setFieldErrors(next);
      setSubmitError(Object.keys(next).length > 0 ? null : "m54.action.invalid");
      return;
    }

    setFieldErrors({});
    setSubmitError(null);
    try {
      if (item) {
        await updateItem.mutateAsync({ itemId: item.id, input: parsed.data });
        onClose();
        onSuccess("m54.item.updated");
      } else {
        await addItem.mutateAsync(parsed.data);
        onClose();
        onSuccess("m54.item.added");
      }
    } catch (err) {
      const paths = serverFieldPaths(err);
      const next: FieldErrors = {};
      if (paths.has("name")) next.name = "m54.item.nameRequired";
      if (paths.has("price")) next.price = "m54.item.priceInvalid";
      if (Object.keys(next).length > 0) {
        setFieldErrors(next);
        setSubmitError(null);
      } else {
        setSubmitError(m54ErrorKey(err));
      }
    }
  }

  return (
    <form noValidate onSubmit={(event) => void handleSubmit(event)} className="space-y-3">
      <Input
        label={t("m54.item.name")}
        value={name}
        required
        maxLength={120}
        className="min-h-11"
        onChange={(event) => {
          setName(event.target.value);
          setFieldErrors((prev) => ({ ...prev, name: undefined }));
          setSubmitError(null);
        }}
        {...(fieldErrors.name ? { error: t(fieldErrors.name) } : {})}
      />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Select
          label={t("m54.item.category")}
          options={categoryOptions}
          value={category}
          className="min-h-11"
          onChange={(event) => setCategory(event.target.value as MenuCategory)}
        />
        <Input
          label={t("m54.item.price", { currency })}
          inputMode="decimal"
          value={priceText}
          required
          className="min-h-11"
          onChange={(event) => {
            setPriceText(event.target.value);
            setFieldErrors((prev) => ({ ...prev, price: undefined }));
            setSubmitError(null);
          }}
          {...(fieldErrors.price ? { error: t(fieldErrors.price) } : {})}
        />
      </div>
      <fieldset className="space-y-2">
        <legend className="text-body-sm font-medium text-text-primary">
          {t("m54.item.allergens")}
        </legend>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {AllergenTagSchema.options.map((tag) => (
            <Checkbox
              key={tag}
              label={t(`m54.allergen.${camel(tag)}`)}
              checked={allergenTags.includes(tag)}
              containerClassName="min-h-11 items-center"
              onCheckedChange={(checked) =>
                setAllergenTags((prev) => toggleValue(prev, tag, checked === true))
              }
            />
          ))}
        </div>
      </fieldset>
      <fieldset className="space-y-2">
        <legend className="text-body-sm font-medium text-text-primary">
          {t("m54.item.diets")}
        </legend>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {DietTagSchema.options.map((tag) => (
            <Checkbox
              key={tag}
              label={t(`m54.diet.${camel(tag)}`)}
              checked={dietTags.includes(tag)}
              containerClassName="min-h-11 items-center"
              onCheckedChange={(checked) =>
                setDietTags((prev) => toggleValue(prev, tag, checked === true))
              }
            />
          ))}
        </div>
      </fieldset>
      <Switch
        label={t("m54.item.active")}
        checked={active}
        containerClassName="min-h-11 items-center"
        onCheckedChange={setActive}
      />
      {!online && <p className="text-body-sm text-text-secondary">{t("m54.action.offline")}</p>}
      {submitError && (
        <p role="alert" className="text-body-sm text-danger-text">
          {t(submitError)}
        </p>
      )}
      <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
        <Button variant="secondary" className="min-h-11" disabled={busy} onClick={onClose}>
          {t("common.cancel")}
        </Button>
        <Button type="submit" variant="primary" className="min-h-11" disabled={!online || busy}>
          {busy ? t("m54.action.saving") : t("m54.item.save")}
        </Button>
      </div>
    </form>
  );
}

/** Online-only modal to add or edit a canteen menu item (`m54.menu.manage`). No delete. */
export function MenuItemDialog({
  item,
  onNotice,
}: {
  readonly item?: MenuItem;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const online = useOnline();
  const canManage = useM54Permission("m54.menu.manage");
  const [open, setOpen] = useState(false);

  if (!canManage) return null;
  const isEdit = item !== undefined;

  return (
    <Modal
      open={open}
      onOpenChange={setOpen}
      trigger={
        <Button variant={isEdit ? "secondary" : "primary"} className="min-h-11" disabled={!online}>
          {t(isEdit ? "m54.item.edit.open" : "m54.item.add.open")}
        </Button>
      }
      title={t(isEdit ? "m54.item.edit.title" : "m54.item.add.title")}
      description={t(isEdit ? "m54.item.edit.description" : "m54.item.add.description")}
    >
      {open && (
        <MenuItemForm
          {...(item ? { item } : {})}
          onClose={() => setOpen(false)}
          onSuccess={onNotice}
        />
      )}
    </Modal>
  );
}
