import { useText } from "@nexus/i18n";
import { useReportDrafts } from "@nexus/services";
import { Badge, EmptyState } from "@nexus/ui-core";
import { TimeQueryState } from "../m49/StaffPicker";
import { DraftDecision } from "./DraftDecision";
import { card, MoreRows, ReportShape } from "./shared";

/** Report drafts the AI suggested from a question. It never runs one (D216 rule 2). */
export function DraftsTab() {
  const t = useText();
  const query = useReportDrafts();
  const rows = query.data?.items;
  return (
    <section className="space-y-4">
      <h2 className="text-section-title font-semibold">{t("m74.tab.drafts")}</h2>
      {!rows ? (
        <TimeQueryState query={query} />
      ) : rows.length === 0 ? (
        <EmptyState title={t("m74.draft.empty")} />
      ) : (
        <>
          <ul aria-label={t("m74.tab.drafts")} className="space-y-3">
            {rows.map((row) => (
              <li key={row.id} className={card}>
                <div className="flex flex-wrap gap-2">
                  <Badge tone="info">{t("m74.draft.aiLabel")}</Badge>
                  <Badge>{t(`m74.decision.${row.decision}`)}</Badge>
                </div>
                <h3 className="font-semibold text-text-primary">{row.question}</h3>
                <ReportShape report={{ ...row.draft, datasetCode: row.datasetCode }} />
                <h4 className="font-semibold">{t("m74.draft.reasons")}</h4>
                <ul className="list-disc ps-5">
                  {row.reasons.map((reason) => (
                    <li key={reason}>{reason}</li>
                  ))}
                </ul>
                <DraftDecision row={row} />
              </li>
            ))}
          </ul>
          {query.data && <MoreRows page={query.data} />}
        </>
      )}
    </section>
  );
}
