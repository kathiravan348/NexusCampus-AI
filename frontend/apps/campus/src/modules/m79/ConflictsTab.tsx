import type { EdgeSyncConflict } from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useEdgeNodes, useEdgeSyncConflicts } from "@nexus/services";
import { Badge, EmptyState } from "@nexus/ui-core";
import { TimeQueryState } from "../m49/StaffPicker";
import { SettleConflict } from "./SettleConflict";
import { card, MoreRows, useFormats, useModuleName } from "./shared";

const RESOLUTION_KEY = {
  keep_server: "m79.resolution.keepServer",
  keep_client: "m79.resolution.keepNode",
  merged: "m79.resolution.merged",
} as const satisfies Readonly<Record<NonNullable<EdgeSyncConflict["resolution"]>, MessageKey>>;

/** Plain texts for the conflicts we know; any other gets the general text. */
const SUMMARY_KEYS: readonly MessageKey[] = [
  "m79.conflict.gateRecorded",
  "m79.conflict.passChanged",
  "m79.conflict.walletDebited",
  "m79.conflict.cardChanged",
  "m79.conflict.musterMarked",
];
const summaryText = (key: string): MessageKey =>
  SUMMARY_KEYS.find((known) => known === key) ?? "m79.conflict.other";

/** Changes made on a campus server that clash with the central record. Mounted only with the resolve right. */
export function ConflictsTab() {
  const t = useText();
  const { time } = useFormats();
  const moduleName = useModuleName();
  const query = useEdgeSyncConflicts();
  const nodes = useEdgeNodes();
  const rows = query.data?.items;
  return (
    <section className="space-y-4">
      <h2 className="text-section-title font-semibold">{t("m79.tab.conflicts")}</h2>
      <p className="text-text-secondary">{t("m79.conflict.intro")}</p>
      {!rows ? (
        <TimeQueryState query={query} />
      ) : rows.length === 0 ? (
        <EmptyState title={t("m79.conflict.empty")} />
      ) : (
        <>
          <ul aria-label={t("m79.tab.conflicts")} className="space-y-3">
            {rows.map((row) => (
              <li key={row.id} className={card}>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="font-semibold text-text-primary">
                    {t(summaryText(row.summaryKey))}
                  </h3>
                  <Badge tone={row.status === "open" ? "warning" : "success"}>
                    {t(row.status === "open" ? "m79.conflict.open" : "m79.conflict.resolved")}
                  </Badge>
                </div>
                <p>
                  {moduleName(row.moduleId)} ·{" "}
                  {nodes.data?.items.find((node) => node.id === row.nodeId)?.name ??
                    t("m79.node.unknown")}
                </p>
                <p className="text-body-sm text-text-secondary">
                  {t("m79.conflict.since", { time: time(row.createdAt) })}
                </p>
                {row.safetyRecord && <p>{t("m79.conflict.safety")}</p>}
                {row.resolution !== null && <p>{t(RESOLUTION_KEY[row.resolution])}</p>}
                <SettleConflict row={row} />
              </li>
            ))}
          </ul>
          {query.data && <MoreRows page={query.data} />}
        </>
      )}
    </section>
  );
}
