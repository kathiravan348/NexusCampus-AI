import type { ApiClient } from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import { useApiClients } from "@nexus/services";
import { Badge, EmptyState } from "@nexus/ui-core";
import { TimeQueryState } from "../m49/StaffPicker";
import { ApiClientActions, NewApiClient } from "./ApiClientActions";
import { card, MoreRows, useFormats } from "./shared";

const CLIENT = {
  active: { key: "m75.clientStatus.active", tone: "success" },
  suspended: { key: "m75.clientStatus.suspended", tone: "warning" },
  revoked: { key: "m75.clientStatus.revoked", tone: "danger" },
} as const satisfies Readonly<Record<ApiClient["status"], object>>;

/** Programs that may call the API, and exactly what each may do. Mounted only with `m75.apiclients.manage`. */
export function ApiClientsTab() {
  const t = useText();
  const { time, number } = useFormats();
  const query = useApiClients();
  const rows = query.data?.items;
  return (
    <section className="space-y-4">
      <h2 className="text-section-title font-semibold">{t("m75.tab.apiClients")}</h2>
      <p className="text-text-secondary">{t("m75.client.intro")}</p>
      <NewApiClient />
      {!rows ? (
        <TimeQueryState query={query} />
      ) : rows.length === 0 ? (
        <EmptyState title={t("m75.client.empty")} />
      ) : (
        <>
          <ul aria-label={t("m75.tab.apiClients")} className="space-y-3">
            {rows.map((row) => (
              <li key={row.id} className={card}>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="font-semibold text-text-primary">{row.name}</h3>
                  <Badge tone={CLIENT[row.status].tone}>{t(CLIENT[row.status].key)}</Badge>
                </div>
                <p>
                  {t("m75.client.id")} <code className="break-all">{row.clientId}</code>
                </p>
                <div>
                  <p>{t("m75.client.scopes")}</p>
                  <ul className="list-disc ps-5">
                    {row.scopes.map((scope) => (
                      <li key={scope}>
                        <code>{scope}</code>
                      </li>
                    ))}
                  </ul>
                </div>
                <p>{t("m75.client.limit", { limit: number(row.rateLimitPerMinute) })}</p>
                <p className="text-body-sm text-text-secondary">
                  {t("m75.client.secret", {
                    last4: row.secretLast4,
                    time: time(row.secretRotatedAt),
                  })}
                </p>
                {row.revokedAt !== null && (
                  <p>{t("m75.client.revokedAt", { time: time(row.revokedAt) })}</p>
                )}
                <ApiClientActions row={row} />
              </li>
            ))}
          </ul>
          {query.data && <MoreRows page={query.data} />}
        </>
      )}
    </section>
  );
}
