import { useText } from "@nexus/i18n";
import { useStoreSubscriptions } from "@nexus/services";
import { Badge, EmptyState } from "@nexus/ui-core";
import { LoadState, readFailed } from "../m35/MasteryList";
import { camel } from "../m38/SupportPlanList";
import { useProductTitle, useStoreFormat } from "./ProductList";

const STATUS_TONE = {
  trialing: "info",
  active: "success",
  past_due: "warning",
  cancelled: "neutral",
  expired: "neutral",
} as const;

/** Subscriptions: product, status, current period and whether they end with the period. */
export function SubscriptionList() {
  const t = useText();
  const subscriptions = useStoreSubscriptions();
  const title = useProductTitle();
  const { date } = useStoreFormat();

  if (!subscriptions.data || readFailed(subscriptions))
    return <LoadState {...(subscriptions.isError && { retry: subscriptions.refetch })} />;
  if (subscriptions.data.items.length === 0)
    return <EmptyState title={t("m43.subscriptions.empty")} />;

  return (
    <ul aria-label={t("m43.subscriptions.label")} className="space-y-3">
      {subscriptions.data.items.map((row) => (
        <li
          key={row.id}
          className="min-w-0 space-y-1 rounded-lg border border-border-default bg-bg-surface p-4"
        >
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="break-words font-semibold">{title(row.productId)}</h2>
            <Badge tone={STATUS_TONE[row.status]}>
              {t(`m43.subscriptionStatus.${camel(row.status)}`)}
            </Badge>
          </div>
          <p className="text-body-sm">
            {t("m43.subscriptions.period", {
              start: date(row.currentPeriodStart),
              end: date(row.currentPeriodEnd),
            })}
          </p>
          {row.cancelAtPeriodEnd && (
            <p className="text-body-sm text-text-secondary">{t("m43.subscriptions.cancels")}</p>
          )}
        </li>
      ))}
    </ul>
  );
}
