import {
  ShopCategorySchema,
  ShopProductInputSchema,
  type ShopCategory,
  type ShopProduct,
} from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useCreateShopProduct, useTenant, useUpdateShopProduct } from "@nexus/services";
import { Button, Input, Modal, Select, Switch } from "@nexus/ui-core";
import { useState, type FormEvent } from "react";
import { useOnline } from "../../app/RouteGuard";
import { camel } from "../m38/SupportPlanList";
import { m55ErrorKey, serverFieldPaths, useM55Permission } from "./actionError";

type FieldName = "name" | "category" | "campusId" | "gradeLevels";
type FieldErrors = Partial<Record<FieldName, MessageKey>>;

const FIELD_KEYS: Readonly<Record<FieldName, MessageKey>> = {
  name: "m55.product.form.nameRequired",
  category: "m55.product.form.categoryInvalid",
  campusId: "m55.product.form.campusInvalid",
  gradeLevels: "m55.product.form.gradesInvalid",
};

function mapIssues(paths: Iterable<string>): FieldErrors {
  const next: FieldErrors = {};
  for (const path of paths) {
    if (path in FIELD_KEYS) next[path as FieldName] = FIELD_KEYS[path as FieldName];
  }
  return next;
}

function parseGrades(
  raw: string,
): { readonly ok: true; readonly values: string[] } | { readonly ok: false } {
  const parts = raw
    .split(",")
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
  if (parts.length > 20 || parts.some((item) => item.length > 20)) return { ok: false };
  if (new Set(parts).size !== parts.length) return { ok: false };
  return { ok: true, values: parts };
}

function ProductForm({
  product,
  onClose,
  onSuccess,
}: {
  readonly product?: ShopProduct;
  readonly onClose: () => void;
  readonly onSuccess: () => void;
}) {
  const t = useText();
  const online = useOnline();
  const tenant = useTenant();
  const createProduct = useCreateShopProduct();
  const updateProduct = useUpdateShopProduct();
  const pending = createProduct.isPending || updateProduct.isPending;

  const [name, setName] = useState(product?.name ?? "");
  const [category, setCategory] = useState<ShopCategory>(product?.category ?? "uniform");
  const [campusId, setCampusId] = useState(product?.campusId ?? "");
  const [gradesText, setGradesText] = useState(product?.gradeLevels.join(", ") ?? "");
  const [active, setActive] = useState(product?.active ?? true);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [submitError, setSubmitError] = useState<MessageKey | null>(null);

  const categoryOptions = ShopCategorySchema.options.map((value) => ({
    value,
    label: t(`m55.category.${camel(value)}`),
  }));
  const campusOptions = [
    { value: "", label: t("m55.product.form.allCampuses") },
    ...(tenant.data?.campuses ?? []).map((campus) => ({ value: campus.id, label: campus.name })),
  ];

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

    const errors: FieldErrors = {};
    if (!name.trim()) errors.name = "m55.product.form.nameRequired";
    const grades = parseGrades(gradesText);
    if (!grades.ok) errors.gradeLevels = "m55.product.form.gradesInvalid";
    if (Object.keys(errors).length > 0 || !grades.ok) {
      setFieldErrors(errors);
      setSubmitError(null);
      return;
    }

    const parsed = ShopProductInputSchema.safeParse({
      name: name.trim(),
      category,
      campusId: campusId === "" ? null : campusId,
      gradeLevels: grades.values,
      active,
    });
    if (!parsed.success) {
      const mapped = mapIssues(parsed.error.issues.map((issue) => String(issue.path[0] ?? "")));
      setFieldErrors(mapped);
      setSubmitError(Object.keys(mapped).length > 0 ? null : "m55.action.invalid");
      return;
    }

    setFieldErrors({});
    setSubmitError(null);
    try {
      if (product) {
        await updateProduct.mutateAsync({ productId: product.id, input: parsed.data });
      } else {
        await createProduct.mutateAsync(parsed.data);
      }
      onClose();
      onSuccess();
    } catch (err) {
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
        label={t("m55.product.form.name")}
        value={name}
        required
        maxLength={120}
        className="min-h-11"
        onChange={(event) => {
          setName(event.target.value);
          clear("name");
        }}
        {...(fieldErrors.name ? { error: t(fieldErrors.name) } : {})}
      />
      <Select
        label={t("m55.filter.category")}
        options={categoryOptions}
        value={category}
        className="min-h-11"
        onChange={(event) => {
          setCategory(event.target.value as ShopCategory);
          clear("category");
        }}
        {...(fieldErrors.category ? { error: t(fieldErrors.category) } : {})}
      />
      <Select
        label={t("m55.product.form.campus")}
        options={campusOptions}
        value={campusId}
        className="min-h-11"
        onChange={(event) => {
          setCampusId(event.target.value);
          clear("campusId");
        }}
        {...(fieldErrors.campusId ? { error: t(fieldErrors.campusId) } : {})}
      />
      <Input
        type="text"
        label={t("m55.product.form.gradeLevels")}
        description={t("m55.product.form.gradeLevelsHint")}
        value={gradesText}
        className="min-h-11"
        onChange={(event) => {
          setGradesText(event.target.value);
          clear("gradeLevels");
        }}
        {...(fieldErrors.gradeLevels ? { error: t(fieldErrors.gradeLevels) } : {})}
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
          {pending ? t("m55.action.saving") : t("m55.product.form.save")}
        </Button>
      </div>
    </form>
  );
}

/** Online-only add / edit product modal (`m55.store.manage`). Never echoes product name in notices. */
export function ProductDialog({
  product,
  onNotice,
}: {
  readonly product?: ShopProduct;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const online = useOnline();
  const canManage = useM55Permission("m55.store.manage");
  const [open, setOpen] = useState(false);

  if (!canManage) return null;

  const isEdit = product !== undefined;

  return (
    <Modal
      open={open}
      onOpenChange={setOpen}
      trigger={
        <Button
          type="button"
          variant={isEdit ? "secondary" : "primary"}
          size={isEdit ? "sm" : "md"}
          className="min-h-11"
          disabled={!online}
        >
          {t(isEdit ? "m55.product.edit.open" : "m55.product.add.open")}
        </Button>
      }
      title={t(isEdit ? "m55.product.edit.title" : "m55.product.add.title")}
      description={t(isEdit ? "m55.product.edit.description" : "m55.product.add.description")}
    >
      {open && (
        <ProductForm
          {...(product ? { product } : {})}
          onClose={() => setOpen(false)}
          onSuccess={() => onNotice(isEdit ? "m55.product.updated" : "m55.product.created")}
        />
      )}
    </Modal>
  );
}
