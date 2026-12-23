import type { WebhookDelivery, WebhookSubscription } from "@nexus/contracts";
import { type MessageKey, useText } from "@nexus/i18n";
import { useWebhookDeliveries, useWebhookSubscriptions } from "@nexus/services";
import { Badge, EmptyState } from "@nexus/ui-core";
import { TimeQueryState } from "../m49/StaffPicker";
import { NewWebhook, WebhookActions } from "./WebhookActions";
import { card, MoreRows, useFormats } from "./shared";

const WEBHOOK = {
  active: { key: "m75.webhookStatus.active", tone: "success" },
  paused: { key: "m75.webhookStatus.paused", tone: "neutral" },
  disabled: { key: "m75.webhookStatus.disabled", tone: "danger" },
} as const satisfies Readonly<Record<WebhookSubscription["status"], object>>;

const DELIVERY = {
  pending: { key: "m75.deliveryStatus.pending", tone: "info" },
  delivered: { key: "m75.deliveryStatus.delivered", tone: "success" },
  failed: { key: "m75.deliveryStatus.failed", tone: "warning" },
  abandoned: { key: "m75.deliveryStatus.abandoned", tone: "danger" },
} as const satisfies Readonly<Record<WebhookDelivery["status"], object>>;

/** Why the server switched an address off (D292). */
const REASON: Readonly<Record<string, MessageKey>> = {
  gone: "m75.webhookReason.gone",
  too_many_failures: "m75.webhookReason.tooManyFailures",
};
const reasonKey = (code: string): MessageKey =>
  (Object.hasOwn(REASON, code) ? REASON[code] : undefined) ?? "m75.webhookReason.other";

/** The host only: the rest of a webhook address can carry a key (D241). */
const hostOf = (url: string) => (URL.canParse(url) ? new URL(url).host : "—");

/** Where events are sent, and whether they arrived. Mounted only with `m75.webhooks.manage`. */
export function WebhooksTab() {
  const t = useText();
  const { time, number } = useFormats();
  const webhooks = useWebhookSubscriptions();
  const deliveries = useWebhookDeliveries();
  const rows = webhooks.data?.items;
  return (
    <section className="space-y-4">
      <h2 className="text-section-title font-semibold">{t("m75.tab.webhooks")}</h2>
      <p className="text-text-secondary">{t("m75.webhook.intro")}</p>
      <NewWebhook />
      {!rows ? (
        <TimeQueryState query={webhooks} />
      ) : !deliveries.data ? (
        <TimeQueryState query={deliveries} />
      ) : rows.length === 0 ? (
        <EmptyState title={t("m75.webhook.empty")} />
      ) : (
        <>
          <ul aria-label={t("m75.tab.webhooks")} className="space-y-3">
            {rows.map((row) => {
              const sent = deliveries.data.items.filter((item) => item.subscriptionId === row.id);
              return (
                <li key={row.id} className={card}>
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-semibold text-text-primary">{hostOf(row.url)}</h3>
                    <Badge tone={WEBHOOK[row.status].tone}>{t(WEBHOOK[row.status].key)}</Badge>
                  </div>
                  {row.disabledReason !== null && <p>{t(reasonKey(row.disabledReason))}</p>}
                  <p>
                    {t("m75.webhook.events")} <code>{row.eventTypes.join(" · ")}</code>
                  </p>
                  <p className="text-body-sm text-text-secondary">
                    {t("m75.webhook.signed", {
                      last4: row.signingSecretLast4,
                      attempts: number(row.maxAttempts),
                    })}
                  </p>
                  <WebhookActions row={row} />
                  {sent.length > 0 && (
                    <>
                      <h4 className="font-semibold">{t("m75.delivery.title")}</h4>
                      <ul className="space-y-3">
                        {sent.map((item) => (
                          <li
                            key={item.id}
                            className="space-y-1 border-s border-border-default ps-3"
                          >
                            <div className="flex flex-wrap items-center gap-2">
                              <code>{item.eventType}</code>
                              <Badge tone={DELIVERY[item.status].tone}>
                                {t(DELIVERY[item.status].key)}
                              </Badge>
                            </div>
                            <p className="text-body-sm text-text-secondary">
                              {t("m75.delivery.attempt", {
                                attempt: number(item.attempt),
                                time: time(item.createdAt),
                              })}
                            </p>
                            {item.status === "failed" && item.responseStatus !== null && (
                              <p>
                                {t("m75.delivery.answer", { code: String(item.responseStatus) })}
                              </p>
                            )}
                            {item.nextAttemptAt !== null && (
                              <p>{t("m75.delivery.next", { time: time(item.nextAttemptAt) })}</p>
                            )}
                          </li>
                        ))}
                      </ul>
                    </>
                  )}
                </li>
              );
            })}
          </ul>
          {webhooks.data && <MoreRows page={webhooks.data} />}
          <MoreRows page={deliveries.data} />
        </>
      )}
    </section>
  );
}
