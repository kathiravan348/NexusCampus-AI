import {
  RestockDecisionSchema,
  type RestockDecision,
  type RestockSuggestion,
} from "@nexus/contracts";
import {
  formatDate,
  formatDateTime,
  isPseudoLocale,
  SOURCE_LOCALE,
  useText,
  type MessageKey,
} from "@nexus/i18n";
import { useRestockSuggestions } from "@nexus/services";
import { Badge, EmptyState, Select } from "@nexus/ui-core";
import { useState } from "react";
import { useOnline } from "../../app/RouteGuard";
import { useRuntime } from "../../app/TenantRuntime";
import { camel } from "../m38/SupportPlanList";
import { TimeQueryState } from "../m49/StaffPicker";
import { useM55Permission } from "./actionError";
import { card, ShopVariantLabelsProvider, useVariantLabel } from "./ProductsTab";
import { RestockDecision as RestockDecisionControls } from "./RestockDecision";

const DECISION_TONE: Readonly<Record<RestockDecision, "neutral" | "success" | "info" | "danger">> =
  {
    pending: "neutral",
    accepted: "success",
    edited: "info",
    rejected: "danger",
  };

/** AI restock suggestions (M55, `m55.store.manage` only; human decision controls on pending items). */
export function RestockTab() {
  const t = useText();
  const online = useOnline();
  const canManage = useM55Permission("m55.store.manage");
  const [decision, setDecision] = useState<RestockDecision | "">("");
  const [notice, setNotice] = useState<MessageKey | null>(null);
  const suggestions = useRestockSuggestions(decision === "" ? {} : { decision });

  const options = [
    { value: "", label: t("m55.filter.allDecisions") },
    ...RestockDecisionSchema.options.map((value) => ({
      value,
      label: t(`m55.restock.decision.${camel(value)}`),
    })),
  ];

  return (
    <section className="space-y-3">
      <h2 className="text-section-title font-semibold">{t("m55.tab.restock")}</h2>
      {canManage && !online && (
        <p className="text-body-sm text-text-secondary">{t("m55.action.offline")}</p>
      )}
      <div aria-live="polite" aria-atomic="true">
        {notice && (
          <p role="status" className="text-body-sm text-text-primary">
            {t(notice)}
          </p>
        )}
      </div>
      <div className="max-w-xs">
        <Select
          label={t("m55.filter.decision")}
          options={options}
          value={decision}
          onChange={(event) => setDecision(event.target.value as RestockDecision | "")}
        />
      </div>
      {!suggestions.data ? (
        <TimeQueryState query={suggestions} />
      ) : suggestions.data.items.length === 0 ? (
        <EmptyState title={t("common.empty")} />
      ) : (
        <ShopVariantLabelsProvider>
          <ul aria-label={t("m55.tab.restock")} className="space-y-3">
            {suggestions.data.items.map((suggestion) => (
              <RestockCard key={suggestion.id} suggestion={suggestion} onNotice={setNotice} />
            ))}
          </ul>
        </ShopVariantLabelsProvider>
      )}
    </section>
  );
}

function RestockCard({
  suggestion,
  onNotice,
}: {
  readonly suggestion: RestockSuggestion;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;

  return (
    <li className={card}>
      <div className="flex flex-wrap gap-2">
        <Badge tone="brand">{t("m55.restock.aiLabel")}</Badge>
        <Badge tone={DECISION_TONE[suggestion.decision]}>
          {t(`m55.restock.decision.${camel(suggestion.decision)}`)}
        </Badge>
      </div>
      <h3 className="font-semibold text-text-primary">
        {formatDate(suggestion.createdAt, { locale: safeLocale, timeZone })}
      </h3>
      <ul className="space-y-1 text-body-sm text-text-primary">
        {suggestion.lines.map((line) => (
          <RestockLineRow
            key={line.variantId}
            variantId={line.variantId}
            suggestedQuantity={line.suggestedQuantity}
          />
        ))}
      </ul>
      <div className="space-y-1">
        <p className="text-body-sm font-medium text-text-secondary">{t("m55.restock.reasons")}</p>
        <ul className="list-disc ps-5 text-body-sm text-text-secondary">
          {suggestion.reasons.map((reason) => (
            <li key={reason}>{reason}</li>
          ))}
        </ul>
      </div>
      {suggestion.decidedAt !== null && (
        <p className="text-body-sm text-text-secondary">
          {t("m55.restock.decidedAt", {
            time: formatDateTime(suggestion.decidedAt, { locale: safeLocale, timeZone }),
          })}
        </p>
      )}
      <RestockDecisionControls suggestion={suggestion} onNotice={onNotice} />
    </li>
  );
}

function RestockLineRow({
  variantId,
  suggestedQuantity,
}: {
  readonly variantId: string;
  readonly suggestedQuantity: number;
}) {
  const t = useText();
  const label = useVariantLabel(variantId);

  return (
    <li className="flex flex-wrap justify-between gap-2">
      <span>{label}</span>
      <span className="font-medium">{t("m55.restock.quantity", { count: suggestedQuantity })}</span>
    </li>
  );
}
