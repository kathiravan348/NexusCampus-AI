import type { Trust } from "@nexus/contracts";
import { formatDateTime, useText, type MessageKey } from "@nexus/i18n";
import { useServiceStatus, useStatusIncidents } from "@nexus/services";
import { Badge, EmptyState } from "@nexus/ui-core";
import { TimeQueryState } from "../m49/StaffPicker";
import { card, REGION_KEY, type TrustFormat } from "./shared";

const STATE = {
  operational: { key: "m82.state.operational", tone: "success" },
  degraded: { key: "m82.state.degraded", tone: "warning" },
  partial_outage: { key: "m82.state.partialOutage", tone: "danger" },
  major_outage: { key: "m82.state.majorOutage", tone: "danger" },
  maintenance: { key: "m82.state.maintenance", tone: "info" },
} as const satisfies Readonly<Record<Trust.ServiceState, object>>;

const OVERALL_KEY = {
  operational: "m82.overall.operational",
  degraded: "m82.overall.degraded",
  partial_outage: "m82.overall.partialOutage",
  major_outage: "m82.overall.majorOutage",
  maintenance: "m82.overall.maintenance",
} as const satisfies Readonly<Record<Trust.ServiceState, MessageKey>>;

const IMPACT_KEY = {
  minor: "m82.impact.minor",
  major: "m82.impact.major",
  critical: "m82.impact.critical",
  maintenance: "m82.state.maintenance",
} as const satisfies Readonly<Record<Trust.StatusIncident["impact"], MessageKey>>;

/** Plain names of the parts of the service; any other part shows its code. */
const COMPONENT_KEY: Readonly<Record<string, MessageKey>> = {
  api: "m82.component.api",
  web_app: "m82.component.webApp",
  mobile_sync: "m82.component.mobileSync",
  file_storage: "m82.component.fileStorage",
  ai_gateway: "m82.component.aiGateway",
  notifications: "m82.component.notifications",
};

/** Platform-wide status and incidents: public, without tenant data (D216 rule 10). */
export function StatusSection({ format }: { readonly format: TrustFormat }) {
  const t = useText();
  const status = useServiceStatus();
  const incidents = useStatusIncidents();
  const time = (value: string) => formatDateTime(value, format);
  const componentName = (code: string) => {
    const known = Object.hasOwn(COMPONENT_KEY, code) ? COMPONENT_KEY[code] : undefined;
    return known ? t(known) : code;
  };
  const rows = incidents.data?.items;
  return (
    <div className="space-y-6">
      <section className="space-y-4">
        <h2 className="text-section-title font-semibold">{t("m82.tab.status")}</h2>
        {status.data === null ? (
          <EmptyState title={t("m82.status.none.title")} description={t("m82.status.none.body")} />
        ) : !status.data ? (
          <TimeQueryState query={status} />
        ) : (
          <>
            <p className="font-semibold text-text-primary">{t(OVERALL_KEY[status.data.overall])}</p>
            <p className="text-body-sm text-text-secondary">
              {t("m82.status.checked", { time: time(status.data.generatedAt) })}{" "}
              {t("m82.timeZone", { zone: format.timeZone })}
            </p>
            <ul aria-label={t("m82.tab.status")} className="grid gap-3 md:grid-cols-2">
              {status.data.components.map((row) => (
                <li key={row.code} className={card}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="font-semibold text-text-primary">{componentName(row.code)}</h3>
                    <Badge tone={STATE[row.status].tone}>{t(STATE[row.status].key)}</Badge>
                  </div>
                  <p className="text-body-sm text-text-secondary">{t(REGION_KEY[row.region])}</p>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>
      <section className="space-y-4">
        <h2 className="text-section-title font-semibold">{t("m82.incident.title")}</h2>
        {!rows ? (
          <TimeQueryState query={incidents} />
        ) : rows.length === 0 ? (
          <EmptyState title={t("m82.incident.empty")} />
        ) : (
          <ul aria-label={t("m82.incident.title")} className="space-y-3">
            {[...rows]
              .sort(
                (a, b) =>
                  Number(a.resolvedAt !== null) - Number(b.resolvedAt !== null) ||
                  Date.parse(b.startedAt) - Date.parse(a.startedAt),
              )
              .map((row) => (
                <li key={row.id} className={card}>
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-semibold text-text-primary">{row.title}</h3>
                    <Badge tone={row.status === "resolved" ? "success" : "warning"}>
                      {t(`m82.incidentState.${row.status}`)}
                    </Badge>
                    <Badge>{t(IMPACT_KEY[row.impact])}</Badge>
                  </div>
                  <p className="text-body-sm text-text-secondary">
                    {t("m82.incident.affects", {
                      parts: row.componentCodes.map(componentName).join(" · "),
                    })}
                  </p>
                  <ol className="space-y-2">
                    {[...row.updates].reverse().map((update) => (
                      <li key={`${update.at}:${update.status}`}>
                        <p className="text-body-sm text-text-secondary">
                          {time(update.at)} · {t(`m82.incidentState.${update.status}`)}
                        </p>
                        <p>{update.message}</p>
                      </li>
                    ))}
                  </ol>
                </li>
              ))}
          </ul>
        )}
      </section>
    </div>
  );
}
