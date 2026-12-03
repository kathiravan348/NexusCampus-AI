import { formatNumber, isPseudoLocale, SOURCE_LOCALE, useText } from "@nexus/i18n";
import { useCoupons } from "@nexus/services";
import { Badge, EmptyState } from "@nexus/ui-core";
import { useRuntime } from "../../app/TenantRuntime";
import { LoadState, readFailed } from "../m35/MasteryList";
import { CouponToggle } from "./CouponToggle";
import { useCanManageStore, useProductTitle, useStoreFormat } from "./ProductList";

/** Coupons: discount, products, validity, redemptions and whether they can be used. */
export function CouponList() {
  const t = useText();
  const { locale } = useRuntime();
  const safe = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const coupons = useCoupons();
  const title = useProductTitle();
  const { money, date } = useStoreFormat();
  const manage = useCanManageStore();

  if (!coupons.data || readFailed(coupons))
    return <LoadState {...(coupons.isError && { retry: coupons.refetch })} />;
  if (coupons.data.items.length === 0) return <EmptyState title={t("m43.coupons.empty")} />;

  return (
    <ul aria-label={t("m43.coupons.label")} className="space-y-3">
      {coupons.data.items.map((row) => (
        <li
          key={row.id}
          className="min-w-0 space-y-1 rounded-lg border border-border-default bg-bg-surface p-4"
        >
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="break-all font-semibold">{row.code}</h2>
            <Badge tone={row.active ? "success" : "neutral"}>
              {t(row.active ? "m43.coupons.active" : "m43.coupons.inactive")}
            </Badge>
          </div>
          <p>
            {row.amount !== null && row.currency !== null
              ? t("m43.coupons.amount", { amount: money(row.amount, row.currency) })
              : t("m43.coupons.percent", {
                  percent: formatNumber((row.percentBps ?? 0) / 100, safe, {
                    maximumFractionDigits: 2,
                  }),
                })}
          </p>
          <p className="break-words text-body-sm">
            {row.productIds.length === 0
              ? t("m43.coupons.allProducts")
              : row.productIds.map(title).join(", ")}
          </p>
          <p className="text-body-sm text-text-secondary">
            {row.validUntil
              ? t("m43.coupons.valid", { from: date(row.validFrom), until: date(row.validUntil) })
              : t("m43.coupons.validFrom", { from: date(row.validFrom) })}
          </p>
          <p className="text-body-sm text-text-secondary">
            {row.maxRedemptions === null
              ? t("m43.coupons.usedNoLimit", { used: row.redemptions })
              : t("m43.coupons.used", { used: row.redemptions, max: row.maxRedemptions })}
          </p>
          {manage && <CouponToggle coupon={row} />}
        </li>
      ))}
    </ul>
  );
}
