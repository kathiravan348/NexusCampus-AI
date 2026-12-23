import type { EdgeEnrolment } from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import { useEdgeEnrolments, useEdgeNodes } from "@nexus/services";
import { Badge, EmptyState } from "@nexus/ui-core";
import { TimeQueryState } from "../m49/StaffPicker";
import { DecideRequest } from "./DecideRequest";
import { card, MoreRows, useFormats } from "./shared";

const ENROLMENT = {
  pending: { key: "m79.enrolmentStatus.pending", tone: "info" },
  approved: { key: "m79.enrolmentStatus.approved", tone: "success" },
  rejected: { key: "m79.enrolmentStatus.rejected", tone: "danger" },
  expired: { key: "m79.enrolmentStatus.expired", tone: "neutral" },
} as const satisfies Readonly<Record<EdgeEnrolment["status"], object>>;

/** Who asked to join the network. Only the last four characters of a code exist here (D216 rule 8). */
export function EnrolmentsTab() {
  const t = useText();
  const query = useEdgeEnrolments();
  const nodes = useEdgeNodes();
  const rows = query.data?.items;
  return (
    <section className="space-y-4">
      <h2 className="text-section-title font-semibold">{t("m79.tab.enrolments")}</h2>
      <p className="text-text-secondary">{t("m79.enrolment.intro")}</p>
      {!rows ? (
        <TimeQueryState query={query} />
      ) : rows.length === 0 ? (
        <EmptyState title={t("m79.enrolment.empty")} />
      ) : (
        <>
          <ul aria-label={t("m79.tab.enrolments")} className="space-y-3">
            {rows.map((row) => (
              <Request
                key={row.id}
                row={row}
                name={
                  nodes.data?.items.find((node) => node.id === row.nodeId)?.name ??
                  t("m79.node.unknown")
                }
              />
            ))}
          </ul>
          {query.data && <MoreRows page={query.data} />}
        </>
      )}
    </section>
  );
}

function Request({ row, name }: { readonly row: EdgeEnrolment; readonly name: string }) {
  const t = useText();
  const { time } = useFormats();
  // The server ends a request by its time; the row may still say that it waits.
  const over = row.status === "pending" && Date.parse(row.expiresAt) <= Date.now();
  const status = over ? "expired" : row.status;
  return (
    <li className={card}>
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="font-semibold text-text-primary">{name}</h3>
        <Badge tone={ENROLMENT[status].tone}>{t(ENROLMENT[status].key)}</Badge>
      </div>
      <p>{t("m79.enrolment.code", { hint: row.codeHint })}</p>
      <p className="text-body-sm text-text-secondary">
        {t("m79.enrolment.asked", { time: time(row.createdAt) })}
      </p>
      {status === "pending" && <p>{t("m79.enrolment.expires", { time: time(row.expiresAt) })}</p>}
      {row.decidedAt !== null && (
        <p className="text-body-sm text-text-secondary">
          {t("m79.enrolment.decided", { time: time(row.decidedAt) })}
        </p>
      )}
      {row.rejectionReason !== null && <p>{row.rejectionReason}</p>}
      <DecideRequest row={row} name={name} open={status === "pending"} />
    </li>
  );
}
