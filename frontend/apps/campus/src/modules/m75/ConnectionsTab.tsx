import type { IntegrationConnection, IntegrationKind, MappingSet, SyncJob } from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useIntegrationConnections, useMappingSets, useSyncJobs } from "@nexus/services";
import { Badge, EmptyState } from "@nexus/ui-core";
import { TimeQueryState } from "../m49/StaffPicker";
import { card, MoreRows, useFormats } from "./shared";

const KIND_KEY = {
  lti: "m75.kind.lti",
  oneroster: "m75.kind.oneroster",
  google_workspace: "m75.kind.googleWorkspace",
  microsoft_365: "m75.kind.microsoft365",
  payment_gateway: "m75.kind.paymentGateway",
  messaging_gateway: "m75.kind.messagingGateway",
  government_portal: "m75.kind.governmentPortal",
  other: "m75.kind.other",
} as const satisfies Readonly<Record<IntegrationKind, MessageKey>>;

const CONNECTION = {
  draft: { key: "m75.connectionStatus.draft", tone: "neutral" },
  connected: { key: "m75.connectionStatus.connected", tone: "success" },
  error: { key: "m75.connectionStatus.error", tone: "danger" },
  disconnected: { key: "m75.connectionStatus.disconnected", tone: "neutral" },
} as const satisfies Readonly<Record<IntegrationConnection["status"], object>>;

const JOB = {
  queued: { key: "m75.jobStatus.queued", tone: "neutral" },
  running: { key: "m75.jobStatus.running", tone: "info" },
  succeeded: { key: "m75.jobStatus.succeeded", tone: "success" },
  failed: { key: "m75.jobStatus.failed", tone: "danger" },
  cancelled: { key: "m75.jobStatus.cancelled", tone: "neutral" },
} as const satisfies Readonly<Record<SyncJob["status"], object>>;

/** Plain reasons for the codes we know; any other code gets the general text. */
const ERROR_KEY: Readonly<Record<string, MessageKey>> = {
  token_expired: "m75.error.tokenExpired",
  mapping_invalid: "m75.error.mappingInvalid",
};
const errorKey = (code: string): MessageKey =>
  (Object.hasOwn(ERROR_KEY, code) ? ERROR_KEY[code] : undefined) ?? "m75.error.other";

/** Connections with their latest syncs and matched fields: counts and field names, never a record (D241). */
export function ConnectionsTab() {
  const t = useText();
  const connections = useIntegrationConnections();
  const jobs = useSyncJobs();
  const mappings = useMappingSets();
  const waiting = [connections, jobs, mappings].find((query) => !query.data);
  const rows = connections.data?.items ?? [];
  return (
    <section className="space-y-4">
      <h2 className="text-section-title font-semibold">{t("m75.tab.connections")}</h2>
      {waiting ? (
        <TimeQueryState query={waiting} />
      ) : rows.length === 0 ? (
        <EmptyState title={t("m75.connection.empty")} />
      ) : (
        <>
          <ul aria-label={t("m75.tab.connections")} className="space-y-3">
            {rows.map((row) => (
              <ConnectionCard
                key={row.id}
                connection={row}
                jobs={jobs.data?.items.filter((job) => job.connectionId === row.id) ?? []}
                mapping={mappings.data?.items.find((set) => set.connectionId === row.id)}
              />
            ))}
          </ul>
          {connections.data && <MoreRows page={connections.data} />}
          {jobs.data && <MoreRows page={jobs.data} />}
        </>
      )}
    </section>
  );
}

function ConnectionCard({
  connection,
  jobs,
  mapping,
}: {
  readonly connection: IntegrationConnection;
  readonly jobs: readonly SyncJob[];
  readonly mapping: MappingSet | undefined;
}) {
  const t = useText();
  const { time, number } = useFormats();
  const status = CONNECTION[connection.status];
  return (
    <li className={card}>
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="font-semibold text-text-primary">{connection.name}</h3>
        <Badge>{t(KIND_KEY[connection.kind])}</Badge>
        <Badge tone={status.tone}>{t(status.key)}</Badge>
      </div>
      {connection.lastErrorCode !== null && <p>{t(errorKey(connection.lastErrorCode))}</p>}
      {connection.connectedAt !== null && (
        <p className="text-body-sm text-text-secondary">
          {t("m75.connection.since", { time: time(connection.connectedAt) })}
        </p>
      )}
      {jobs.length > 0 && (
        <>
          <h4 className="font-semibold">{t("m75.job.title")}</h4>
          <ul className="space-y-3">
            {jobs.map((job) => (
              <li key={job.id} className="space-y-1 border-s border-border-default ps-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span>
                    {t(job.direction === "import" ? "m75.job.import" : "m75.job.export", {
                      entity: t(`m75.entity.${job.entity}`),
                    })}
                  </span>
                  <Badge tone={JOB[job.status].tone}>{t(JOB[job.status].key)}</Badge>
                </div>
                {job.startedAt !== null && (
                  <>
                    <p className="text-body-sm text-text-secondary">
                      {t("m75.job.started", { time: time(job.startedAt) })}
                    </p>
                    <p>
                      {t("m75.job.counts", {
                        created: number(job.counts.created),
                        updated: number(job.counts.updated),
                        skipped: number(job.counts.skipped),
                        failed: number(job.counts.failed),
                      })}
                    </p>
                  </>
                )}
                {job.errorCode !== null && <p>{t(errorKey(job.errorCode))}</p>}
              </li>
            ))}
          </ul>
        </>
      )}
      {mapping && (
        <>
          <h4 className="font-semibold">{t("m75.mapping.title")}</h4>
          <ul className="space-y-1">
            {mapping.mappings.map((row) => (
              <li key={row.id}>
                {t(`m75.entity.${row.entity}`)}: <code>{row.externalField}</code> →{" "}
                <code>{row.nexusField}</code>
              </li>
            ))}
          </ul>
        </>
      )}
    </li>
  );
}
