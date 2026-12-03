import {
  formatDate,
  formatDateTime,
  formatMoney,
  isPseudoLocale,
  SOURCE_LOCALE,
  useText,
} from "@nexus/i18n";
import { useMe, useStoreProducts } from "@nexus/services";
import { Badge, EmptyState } from "@nexus/ui-core";
import { useRuntime } from "../../app/TenantRuntime";
import { LoadState, readFailed } from "../m35/MasteryList";
import { camel } from "../m38/SupportPlanList";
import { useStaffName } from "../m41/SessionSchedule";
import { ProductActions } from "./ProductActions";

const STATUS_TONE = { draft: "neutral", published: "success", archived: "warning" } as const;

/** Store administrators with `m43.store.manage` publish, archive, switch coupons and refund (NEX-310). */
export function useCanManageStore(): boolean {
  return useMe().data?.permissions.includes("m43.store.manage") ?? false;
}

/** Money, dates and times in the viewer's locale and the institution's time zone. */
export function useStoreFormat() {
  const { locale, timeZone } = useRuntime();
  const safe = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  return {
    money: (minor: number, currency: string) => formatMoney(minor, currency, safe),
    date: (instant: string) => formatDate(instant, { locale: safe, timeZone }),
    time: (instant: string) => formatDateTime(instant, { locale: safe, timeZone }),
  };
}

/** Product title by id from the store catalogue. */
export function useProductTitle() {
  const t = useText();
  const products = useStoreProducts();
  return (id: string) =>
    products.data?.items.find((row) => row.id === id)?.title ?? t("m43.products.unknown");
}

/** `a•••@domain` — personal e-mail addresses are masked for viewers who do not manage the store (V-7). */
export function maskEmail(email: string): string {
  const at = email.lastIndexOf("@");
  return at < 1 ? "•••" : `${email[0]}•••${email.slice(at)}`;
}

/** Store products: kind, status, price, subscription terms, AI-drafted copy and who published it (A-4). */
export function ProductList() {
  const t = useText();
  const products = useStoreProducts();
  const staffName = useStaffName();
  const { money } = useStoreFormat();
  const manage = useCanManageStore();

  if (!products.data || readFailed(products))
    return <LoadState {...(products.isError && { retry: products.refetch })} />;
  if (products.data.items.length === 0) return <EmptyState title={t("m43.products.empty")} />;

  return (
    <ul aria-label={t("m43.products.label")} className="space-y-3">
      {products.data.items.map((row) => (
        <li
          key={row.id}
          className="min-w-0 space-y-2 rounded-lg border border-border-default bg-bg-surface p-4"
        >
          <h2 className="break-words font-semibold">{row.title}</h2>
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="neutral">{t(`m43.productKind.${camel(row.kind)}`)}</Badge>
            <Badge tone={STATUS_TONE[row.status]}>{t(`m43.productStatus.${row.status}`)}</Badge>
            {row.copySource === "ai_draft" && <Badge tone="info">{t("m43.products.aiCopy")}</Badge>}
          </div>
          <p>
            <span className="font-semibold">{money(row.price, row.currency)}</span>
            {row.compareAtPrice !== null && (
              <span className="ms-2 text-body-sm text-text-secondary">
                {t("m43.products.was", { price: money(row.compareAtPrice, row.currency) })}
              </span>
            )}
          </p>
          {row.billingInterval && (
            <p className="text-body-sm">
              {t(row.billingInterval === "month" ? "m43.products.monthly" : "m43.products.yearly")}
              {row.trialDays ? ` · ${t("m43.products.trial", { days: row.trialDays })}` : ""}
            </p>
          )}
          <p className="text-body-sm text-text-secondary">
            {t("m43.products.items", { count: row.refIds.length })}
          </p>
          {row.publishedByStaffProfileId && (
            <p className="text-body-sm text-text-secondary">
              {t("m43.products.publishedBy", { person: staffName(row.publishedByStaffProfileId) })}
            </p>
          )}
          {manage && <ProductActions product={row} />}
        </li>
      ))}
    </ul>
  );
}
