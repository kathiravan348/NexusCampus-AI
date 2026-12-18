import {
  ShopCategorySchema,
  type ShopCategory,
  type ShopProduct,
  type ShopVariant,
} from "@nexus/contracts";
import { formatMoney, isPseudoLocale, SOURCE_LOCALE, useText, type MessageKey } from "@nexus/i18n";
import { useShopProducts, useShopVariants } from "@nexus/services";
import { Badge, Button, EmptyState, Select, Switch } from "@nexus/ui-core";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { useOnline } from "../../app/RouteGuard";
import { useRuntime } from "../../app/TenantRuntime";
import { camel } from "../m38/SupportPlanList";
import { TimeQueryState } from "../m49/StaffPicker";
import { ProductDialog } from "./ProductDialog";
import { VariantDialog } from "./VariantDialog";

export const card = "min-w-0 space-y-2 break-words rounded-lg border border-border-default p-3";

const EMPTY_LABELS = new Map<string, string>();
const VariantLabelsContext = createContext<ReadonlyMap<string, string>>(EMPTY_LABELS);

/** Loads variant labels across tenant products only when mounted (opened order row or restock tab). */
export function ShopVariantLabelsProvider({ children }: { readonly children: ReactNode }) {
  const products = useShopProducts();
  const [byProduct, setByProduct] = useState<Readonly<Record<string, readonly ShopVariant[]>>>({});

  const onLoaded = useCallback((productId: string, variants: readonly ShopVariant[]) => {
    setByProduct((prev) =>
      prev[productId] === variants ? prev : { ...prev, [productId]: variants },
    );
  }, []);

  const labels = useMemo(() => {
    const productNames = new Map<string, string>();
    for (const product of products.data?.items ?? []) {
      productNames.set(product.id, product.name);
    }
    const map = new Map<string, string>();
    for (const [productId, variants] of Object.entries(byProduct)) {
      const productName = productNames.get(productId);
      for (const variant of variants) {
        map.set(variant.id, productName ? `${productName} — ${variant.label}` : variant.label);
      }
    }
    return map;
  }, [products.data, byProduct]);

  return (
    <VariantLabelsContext.Provider value={labels}>
      {(products.data?.items ?? []).map((product) => (
        <ProductVariantsLoader key={product.id} productId={product.id} onLoaded={onLoaded} />
      ))}
      {children}
    </VariantLabelsContext.Provider>
  );
}

function ProductVariantsLoader({
  productId,
  onLoaded,
}: {
  readonly productId: string;
  readonly onLoaded: (productId: string, variants: readonly ShopVariant[]) => void;
}) {
  const variants = useShopVariants(productId);
  useEffect(() => {
    if (variants.data?.items) {
      onLoaded(productId, variants.data.items);
    }
  }, [productId, variants.data?.items, onLoaded]);
  return null;
}

/** Resolves a variant label without ever rendering a raw id (M55, V-7). */
export function useVariantLabel(variantId: string): string {
  const t = useText();
  const labels = useContext(VariantLabelsContext);
  return labels.get(variantId) ?? t("m55.variant.unknown");
}

/** Campus store product catalogue (M55, `m55.store.read`): variants load only when a product is chosen. */
export function ProductsTab({ canManage }: { readonly canManage: boolean }) {
  const t = useText();
  const online = useOnline();
  const [category, setCategory] = useState<ShopCategory | "">("");
  const [includeInactive, setIncludeInactive] = useState(false);
  const [selectedProductId, setSelectedProductId] = useState<string | null>(null);
  const [notice, setNotice] = useState<MessageKey | null>(null);

  const products = useShopProducts({
    ...(category === "" ? {} : { category }),
    ...(canManage && includeInactive ? {} : { active: true }),
  });

  const options = [
    { value: "", label: t("m55.filter.allCategories") },
    ...ShopCategorySchema.options.map((value) => ({
      value,
      label: t(`m55.category.${camel(value)}`),
    })),
  ];

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-section-title font-semibold">{t("m55.tab.products")}</h2>
        {canManage && <ProductDialog onNotice={setNotice} />}
      </div>
      {canManage && !online && (
        <p className="text-body-sm text-text-secondary">{t("m55.action.offline")}</p>
      )}
      <div aria-live="polite" aria-atomic="true">
        {notice && (
          <p role="status" className="text-body-sm text-text-primary">
            {t(notice)}
          </p>
        )}
      </div>
      <div className="flex flex-wrap items-end gap-4">
        <div className="min-w-48 max-w-xs flex-1">
          <Select
            label={t("m55.filter.category")}
            options={options}
            value={category}
            onChange={(event) => {
              setCategory(event.target.value as ShopCategory | "");
              setSelectedProductId(null);
            }}
          />
        </div>
        {canManage && (
          <div className="min-h-11 flex items-center">
            <Switch
              label={t("m55.filter.includeInactive")}
              checked={includeInactive}
              onCheckedChange={setIncludeInactive}
            />
          </div>
        )}
      </div>
      {!products.data ? (
        <TimeQueryState query={products} />
      ) : products.data.items.length === 0 ? (
        <EmptyState title={t("common.empty")} />
      ) : (
        <ul aria-label={t("m55.tab.products")} className="space-y-3">
          {products.data.items.map((product) => {
            const selected = selectedProductId === product.id;
            return (
              <ProductCard
                key={product.id}
                product={product}
                canManage={canManage}
                includeInactive={includeInactive}
                selected={selected}
                onToggle={() => setSelectedProductId(selected ? null : product.id)}
                onNotice={setNotice}
              />
            );
          })}
        </ul>
      )}
    </section>
  );
}

function ProductCard({
  product,
  canManage,
  includeInactive,
  selected,
  onToggle,
  onNotice,
}: {
  readonly product: ShopProduct;
  readonly canManage: boolean;
  readonly includeInactive: boolean;
  readonly selected: boolean;
  readonly onToggle: () => void;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();

  return (
    <li className={card}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-semibold text-text-primary">{product.name}</h3>
            <Badge tone="neutral">{t(`m55.category.${camel(product.category)}`)}</Badge>
            {canManage && !product.active && (
              <Badge tone="warning">{t("m55.badge.inactive")}</Badge>
            )}
          </div>
          {product.gradeLevels.length > 0 && (
            <p className="text-body-sm text-text-secondary">
              {t("m55.product.gradeLevels", { grades: product.gradeLevels.join(", ") })}
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canManage && <ProductDialog product={product} onNotice={onNotice} />}
          <Button
            type="button"
            variant="secondary"
            size="sm"
            className="min-h-11"
            aria-expanded={selected}
            onClick={onToggle}
          >
            {t(selected ? "m55.product.hideVariants" : "m55.product.showVariants")}
          </Button>
        </div>
      </div>
      {selected && (
        <ProductVariantsPanel
          productId={product.id}
          canManage={canManage}
          includeInactive={includeInactive}
          onNotice={onNotice}
        />
      )}
    </li>
  );
}

function ProductVariantsPanel({
  productId,
  canManage,
  includeInactive,
  onNotice,
}: {
  readonly productId: string;
  readonly canManage: boolean;
  readonly includeInactive: boolean;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const { locale } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const variants = useShopVariants(productId);

  if (!variants.data) return <TimeQueryState query={variants} />;

  const visible =
    canManage && includeInactive
      ? variants.data.items
      : variants.data.items.filter((variant) => variant.active);

  return (
    <div className="space-y-2 pt-1">
      {canManage && <VariantDialog productId={productId} onNotice={onNotice} />}
      {visible.length === 0 ? (
        <p className="text-body-sm text-text-secondary">{t("m55.product.noVariants")}</p>
      ) : (
        <ul aria-label={t("m55.product.variantsHeading")} className="grid gap-2 sm:grid-cols-2">
          {visible.map((variant) => (
            <li
              key={variant.id}
              className="min-w-0 space-y-1 break-words rounded-md border border-border-default p-2.5"
            >
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <span className="font-medium text-text-primary">{variant.label}</span>
                <span className="text-body-sm font-medium text-text-primary">
                  {formatMoney(variant.price, variant.currency, safeLocale)}
                </span>
              </div>
              <p className="text-body-sm text-text-secondary">
                {t("m55.variant.sku", { sku: variant.sku })}
              </p>
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <div className="flex flex-wrap gap-1.5">
                  {variant.stockItemId === null && (
                    <Badge tone="info">{t("m55.variant.madeToOrder")}</Badge>
                  )}
                  {canManage && !variant.active && (
                    <Badge tone="warning">{t("m55.badge.inactive")}</Badge>
                  )}
                </div>
                {canManage && (
                  <VariantDialog productId={productId} variant={variant} onNotice={onNotice} />
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
