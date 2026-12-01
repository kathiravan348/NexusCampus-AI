import { formatNumber, isPseudoLocale, SOURCE_LOCALE, useText } from "@nexus/i18n";
import { useAffiliateConversions, useAffiliates } from "@nexus/services";
import { Badge, EmptyState } from "@nexus/ui-core";
import { useRuntime } from "../../app/TenantRuntime";
import { LoadState, readFailed } from "../m35/MasteryList";
import { maskEmail, useStoreFormat } from "./ProductList";

const CONVERSION_TONE = {
  pending: "info",
  approved: "success",
  paid: "success",
  reversed: "neutral",
} as const;

/** Affiliates (store managers only): code, commission, status, masked payout e-mail and conversions. */
export function AffiliateList() {
  const t = useText();
  const { locale } = useRuntime();
  const safe = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const affiliates = useAffiliates();
  const conversions = useAffiliateConversions();
  const { money } = useStoreFormat();

  if (readFailed(affiliates) || readFailed(conversions))
    return (
      <LoadState
        retry={() => {
          void affiliates.refetch();
          void conversions.refetch();
        }}
      />
    );
  if (!affiliates.data || !conversions.data) return <LoadState />;
  if (affiliates.data.items.length === 0) return <EmptyState title={t("m43.affiliates.empty")} />;

  return (
    <ul aria-label={t("m43.affiliates.label")} className="space-y-3">
      {affiliates.data.items.map((row) => {
        const own = conversions.data.items.filter((item) => item.affiliateId === row.id);
        return (
          <li
            key={row.id}
            className="min-w-0 space-y-2 rounded-lg border border-border-default bg-bg-surface p-4"
          >
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="break-words font-semibold">{row.name}</h2>
              <Badge tone={row.status === "active" ? "success" : "neutral"}>
                {t(`m43.affiliateStatus.${row.status}`)}
              </Badge>
            </div>
            <p className="break-all text-body-sm">
              {t("m43.affiliates.meta", {
                code: row.code,
                percent: formatNumber(row.commissionBps / 100, safe, { maximumFractionDigits: 2 }),
                email: maskEmail(row.payoutEmail),
              })}
            </p>
            {own.length === 0 ? (
              <p className="text-body-sm text-text-secondary">{t("m43.affiliates.none")}</p>
            ) : (
              <ul aria-label={t("m43.affiliates.conversions")} className="space-y-1">
                {own.map((item) => (
                  <li key={item.id} className="flex flex-wrap items-center gap-2 text-body-sm">
                    <span>
                      {t("m43.affiliates.commission", {
                        amount: money(item.commission, item.currency),
                      })}
                    </span>
                    <Badge tone={CONVERSION_TONE[item.status]}>
                      {t(`m43.conversionStatus.${item.status}`)}
                    </Badge>
                  </li>
                ))}
              </ul>
            )}
          </li>
        );
      })}
    </ul>
  );
}
