import { useText } from "@nexus/i18n";
import { useIntegrationConnections, useMappingSuggestions } from "@nexus/services";
import { Badge, EmptyState } from "@nexus/ui-core";
import { TimeQueryState } from "../m49/StaffPicker";
import { SuggestionActions } from "./SuggestionActions";
import { card, MoreRows } from "./shared";

/** Below this the AI is unsure, and the card says so. */
const UNSURE_BELOW = 0.6;

/** Field matches the AI suggests from field names only; a person decides, and no mapping changes (D216 rule 2). */
export function SuggestionsTab() {
  const t = useText();
  const query = useMappingSuggestions();
  const connections = useIntegrationConnections();
  const rows = query.data?.items;
  return (
    <section className="space-y-4">
      <h2 className="text-section-title font-semibold">{t("m75.tab.suggestions")}</h2>
      <p className="text-text-secondary">{t("m75.suggestion.intro")}</p>
      {!rows ? (
        <TimeQueryState query={query} />
      ) : rows.length === 0 ? (
        <EmptyState title={t("m75.suggestion.empty")} />
      ) : (
        <>
          <ul aria-label={t("m75.tab.suggestions")} className="space-y-3">
            {rows.map((row) => (
              <li key={row.id} className={card}>
                <div className="flex flex-wrap gap-2">
                  <Badge tone="info">{t("m75.suggestion.aiLabel")}</Badge>
                  <Badge>{t(`m75.decision.${row.decision}`)}</Badge>
                  {row.confidence < UNSURE_BELOW && (
                    <Badge tone="warning">{t("m75.suggestion.unsure")}</Badge>
                  )}
                </div>
                <h3 className="font-semibold text-text-primary">
                  {t(`m75.entity.${row.entity}`)}: <code>{row.externalField}</code> →{" "}
                  <code>{row.nexusField}</code>
                </h3>
                <p className="text-body-sm text-text-secondary">
                  {connections.data?.items.find((item) => item.id === row.connectionId)?.name}
                </p>
                <ul className="list-disc ps-5">
                  {row.reasons.map((reason) => (
                    <li key={reason}>{reason}</li>
                  ))}
                </ul>
                <SuggestionActions row={row} />
              </li>
            ))}
          </ul>
          {query.data && <MoreRows page={query.data} />}
        </>
      )}
    </section>
  );
}
