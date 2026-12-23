import type { EdgeHealth, EdgeNode } from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useEdgeNodeHealth, useEdgeNodes } from "@nexus/services";
import { Badge, EmptyState } from "@nexus/ui-core";
import { TimeQueryState } from "../m49/StaffPicker";
import { AddNode, NodeActions } from "./NodeActions";
import { card, MoreRows, useFormats, useModuleName } from "./shared";

const NODE = {
  enrolling: { key: "m79.nodeStatus.enrolling", tone: "info" },
  active: { key: "m79.nodeStatus.active", tone: "success" },
  degraded: { key: "m79.nodeStatus.degraded", tone: "warning" },
  offline: { key: "m79.nodeStatus.offline", tone: "danger" },
  retired: { key: "m79.nodeStatus.retired", tone: "neutral" },
} as const satisfies Readonly<Record<EdgeNode["status"], object>>;

const SYNC = {
  in_sync: { key: "m79.syncState.inSync", tone: "success" },
  behind: { key: "m79.syncState.behind", tone: "warning" },
  paused: { key: "m79.syncState.paused", tone: "neutral" },
  failing: { key: "m79.syncState.failing", tone: "danger" },
} as const satisfies Readonly<Record<EdgeHealth["syncState"], object>>;

/** Plain texts for the problems we know; any other gets the general text. */
const ISSUE_KEYS: readonly MessageKey[] = [
  "m79.health.issue.diskLow",
  "m79.health.issue.syncFailing",
];
const issueText = (key: string): MessageKey =>
  ISSUE_KEYS.find((known) => known === key) ?? "m79.health.issue.other";

/** Campus servers and, for people with the read or manage right, how each is doing (D245). */
export function NodesTab({ showHealth }: { readonly showHealth: boolean }) {
  const t = useText();
  const query = useEdgeNodes();
  const rows = query.data?.items;
  return (
    <section className="space-y-4">
      <h2 className="text-section-title font-semibold">{t("m79.tab.nodes")}</h2>
      <AddNode />
      {!rows ? (
        <TimeQueryState query={query} />
      ) : rows.length === 0 ? (
        <EmptyState title={t("m79.node.empty")} />
      ) : (
        <>
          <ul aria-label={t("m79.tab.nodes")} className="space-y-3">
            {rows.map((row) => (
              <NodeCard key={row.id} node={row} showHealth={showHealth} />
            ))}
          </ul>
          {query.data && <MoreRows page={query.data} />}
        </>
      )}
    </section>
  );
}

function NodeCard({ node, showHealth }: { readonly node: EdgeNode; readonly showHealth: boolean }) {
  const t = useText();
  const { time, number } = useFormats();
  const moduleName = useModuleName();
  return (
    <li className={card}>
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="font-semibold text-text-primary">{node.name}</h3>
        <Badge tone={NODE[node.status].tone}>{t(NODE[node.status].key)}</Badge>
      </div>
      <p>{node.siteLabel}</p>
      <p className="text-body-sm text-text-secondary">
        {node.lastSeenAt === null
          ? t("m79.node.neverSeen")
          : t("m79.node.lastSeen", { time: time(node.lastSeenAt) })}
      </p>
      <p className="text-body-sm text-text-secondary">
        {t("m79.node.software", { version: node.softwareVersion })}
      </p>
      <p className="text-body-sm text-text-secondary">{t("m79.node.encrypted")}</p>
      {node.servedModules.length > 0 && (
        <>
          <h4 className="font-semibold">{t("m79.node.serves")}</h4>
          <ul className="list-disc ps-5">
            {node.servedModules.map((served) => (
              <li key={served.moduleId}>
                {served.referenceDataSyncedAt === null
                  ? t("m79.served.empty", { module: moduleName(served.moduleId) })
                  : t("m79.served.items", {
                      module: moduleName(served.moduleId),
                      items: number(served.referenceDataItems),
                      time: time(served.referenceDataSyncedAt),
                    })}
              </li>
            ))}
          </ul>
        </>
      )}
      {showHealth && node.status !== "enrolling" && <Health nodeId={node.id} />}
      <NodeActions node={node} />
    </li>
  );
}

function Health({ nodeId }: { readonly nodeId: string }) {
  const t = useText();
  const { time, number } = useFormats();
  const query = useEdgeNodeHealth();
  if (!query.data) return <TimeQueryState query={query} />;
  const health = query.data.items
    .filter((row) => row.nodeId === nodeId)
    .sort((a, b) => Date.parse(b.reportedAt) - Date.parse(a.reportedAt))
    .at(0);
  if (!health) return <p>{t("m79.health.none")}</p>;
  return (
    <div className="space-y-1">
      <div className="flex flex-wrap items-center gap-2">
        <h4 className="font-semibold">{t("m79.health.title")}</h4>
        <Badge tone={SYNC[health.syncState].tone}>{t(SYNC[health.syncState].key)}</Badge>
      </div>
      <p className="text-body-sm text-text-secondary">
        {t("m79.health.reported", { time: time(health.reportedAt) })}
      </p>
      {health.issueKeys.length > 0 && (
        <ul className="list-disc ps-5">
          {health.issueKeys.map((key) => (
            <li key={key}>{t(issueText(key))}</li>
          ))}
        </ul>
      )}
      <p>
        {t("m79.health.load", {
          cpu: number(Math.round(health.cpuPercent)),
          disk: number(Math.round(health.diskFreePercent)),
        })}
      </p>
      <p>
        {health.oldestPendingAt === null
          ? t("m79.health.nothingWaiting")
          : t("m79.health.waiting", {
              changes: number(health.outboxPending),
              time: time(health.oldestPendingAt),
            })}
      </p>
    </div>
  );
}
