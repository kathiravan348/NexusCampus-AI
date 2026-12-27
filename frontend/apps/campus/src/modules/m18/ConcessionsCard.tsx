import type { Concession, FeePlan } from "@nexus/contracts";
import {
  formatDate,
  formatMoney,
  formatNumber,
  isPseudoLocale,
  SOURCE_LOCALE,
  useText,
} from "@nexus/i18n";
import { useNamesOfLearners } from "@nexus/services";
import { Badge, Button, Card } from "@nexus/ui-core";
import { Plus } from "lucide-react";
import { useState, type ReactNode } from "react";
import { useOnline } from "../../app/RouteGuard";
import { useRuntime } from "../../app/TenantRuntime";
import { ConcessionDialog } from "./ConcessionDialog";
import { CONCESSION_KIND_KEY, CONCESSION_MODE_KEY } from "./concessionKinds";
import { EndConcessionDialog } from "./EndConcessionDialog";
import { defaultReceivedAtLocal } from "./PaymentsTab";

export interface ConcessionsCardProps {
  readonly concessions: readonly Concession[];
  /** Page buttons below the list. */
  readonly pager?: ReactNode;
  readonly plans: readonly FeePlan[];
  readonly fallbackCurrency: string | null;
  /** The viewer may give and end concessions. */
  readonly canManage: boolean;
}

/** Concessions of learners. The personal reason is never shown here (V-7). */
export function ConcessionsCard({
  concessions,
  pager,
  plans,
  fallbackCurrency,
  canManage,
}: ConcessionsCardProps) {
  const t = useText();
  const online = useOnline();
  const { locale } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const names = useNamesOfLearners(concessions.map((row) => row.learnerId)).names;
  const [giving, setGiving] = useState(false);
  const [ending, setEnding] = useState<Concession | null>(null);
  const today = defaultReceivedAtLocal().slice(0, 10);
  const day = (value: string) => formatDate(value, { locale: safeLocale });

  const valueOf = (row: Concession, plan: FeePlan | undefined) => {
    if (row.mode === "percent") {
      return t("m18.plans.percentValue", {
        value: formatNumber(row.value / 100, safeLocale, { maximumFractionDigits: 2 }),
      });
    }
    const currency = plan?.currency ?? fallbackCurrency;
    return currency
      ? formatMoney(row.value, currency, safeLocale)
      : formatNumber(row.value, safeLocale);
  };

  return (
    <Card title={t("m18.plans.concessionsTitle")}>
      <div className="space-y-3">
        {canManage && (
          <Button
            size="sm"
            variant="secondary"
            disabled={!online || plans.length === 0}
            onClick={() => setGiving(true)}
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            {t("m18.concession.give")}
          </Button>
        )}
        {concessions.length === 0 ? (
          <p className="text-body-sm text-text-muted">{t("m18.plans.concessionsEmpty")}</p>
        ) : (
          <ul className="space-y-2">
            {concessions.map((row) => {
              const plan = plans.find((entry) => entry.id === row.feePlanId);
              const name = names.get(row.learnerId);
              const canEnd =
                canManage &&
                row.kind !== "award_credit" &&
                (row.validTo === null || row.validTo > today);
              return (
                <li
                  key={row.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border-default bg-bg-raised p-3"
                >
                  <div className="min-w-0 space-y-1.5">
                    {name && <p className="break-words text-body text-text-primary">{name}</p>}
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge tone="brand">{t(CONCESSION_KIND_KEY[row.kind])}</Badge>
                      <Badge tone="neutral">{t(CONCESSION_MODE_KEY[row.mode])}</Badge>
                    </div>
                    <p className="text-body-sm text-text-secondary">
                      {row.validTo === null
                        ? t("m18.concession.from", { from: day(row.validFrom) })
                        : t("m18.concession.dates", {
                            from: day(row.validFrom),
                            to: day(row.validTo),
                          })}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-number-sm font-semibold text-text-primary tabular-nums">
                      {valueOf(row, plan)}
                    </span>
                    {canEnd && (
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={!online}
                        aria-label={t("m18.concession.endNamed", { name: name ?? "" })}
                        onClick={() => setEnding(row)}
                      >
                        {t("m18.concession.end")}
                      </Button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        {pager}
      </div>
      {giving && (
        <ConcessionDialog plans={plans} online={online} onClose={() => setGiving(false)} />
      )}
      {ending && (
        <EndConcessionDialog concession={ending} online={online} onClose={() => setEnding(null)} />
      )}
    </Card>
  );
}
