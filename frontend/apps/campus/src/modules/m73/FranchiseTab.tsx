import type {
  FranchiseAgreement,
  RoyaltyStatement,
  RoyaltyStatementStatus,
} from "@nexus/contracts";
import { formatDate, formatMoney, useText } from "@nexus/i18n";
import { useFranchiseAgreements, useRoyaltyStatements } from "@nexus/services";
import { Badge, EmptyState } from "@nexus/ui-core";
import { TimeQueryState } from "../m49/StaffPicker";
import { StatementActions } from "./StatementActions";
import { BASIS_KEY, card, MoreRows, useFormatLocale, useGroupNames, usePercent } from "./shared";

const STATEMENT = {
  draft: { key: "m73.statementStatus.draft", tone: "neutral" },
  issued: { key: "m73.statementStatus.issued", tone: "info" },
  paid: { key: "m73.statementStatus.paid", tone: "success" },
  disputed: { key: "m73.statementStatus.disputed", tone: "danger" },
} as const satisfies Readonly<Record<RoyaltyStatementStatus, object>>;

/** Agreements and royalties. Mounted only with `m73.franchise.manage`; never kept on the device. */
export function FranchiseTab() {
  const t = useText();
  const agreements = useFranchiseAgreements();
  const statements = useRoyaltyStatements();
  const rows = agreements.data?.items;
  return (
    <section className="space-y-4">
      <h2 className="text-section-title font-semibold">{t("m73.tab.franchise")}</h2>
      {!rows ? (
        <TimeQueryState query={agreements} />
      ) : !statements.data ? (
        <TimeQueryState query={statements} />
      ) : rows.length === 0 ? (
        <EmptyState title={t("m73.franchise.empty")} />
      ) : (
        <>
          <ul aria-label={t("m73.franchise.agreements")} className="space-y-3">
            {rows.map((agreement) => (
              <AgreementCard
                key={agreement.id}
                agreement={agreement}
                statements={statements.data.items}
              />
            ))}
          </ul>
          {agreements.data && <MoreRows page={agreements.data} />}
          <MoreRows page={statements.data} />
        </>
      )}
    </section>
  );
}

function AgreementCard({
  agreement,
  statements,
}: {
  readonly agreement: FranchiseAgreement;
  readonly statements: readonly RoyaltyStatement[];
}) {
  const t = useText();
  const { locale } = useFormatLocale();
  const names = useGroupNames();
  const percent = usePercent();
  const own = statements
    .filter((row) => row.agreementId === agreement.id)
    .sort(
      (a, b) => b.periodFrom.localeCompare(a.periodFrom) || b.createdAt.localeCompare(a.createdAt),
    );
  const corrected = new Set(statements.map((row) => row.correctsStatementId));
  const rate =
    agreement.rateBps !== null
      ? percent(agreement.rateBps)
      : formatMoney(agreement.amountMinor ?? 0, agreement.currency, locale);
  const from = formatDate(agreement.startsOn, { locale });
  return (
    <li className={card}>
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="font-semibold text-text-primary">
          {names.institution(agreement.institutionId)}
        </h3>
        <Badge tone={agreement.status === "active" ? "success" : "neutral"}>
          {t(agreement.status === "active" ? "m73.franchise.active" : "m73.franchise.ended")}
        </Badge>
      </div>
      <p>{t(BASIS_KEY[agreement.basis], { rate })}</p>
      <p className="text-body-sm text-text-secondary">
        {agreement.endsOn !== null
          ? t("m73.period", { from, to: formatDate(agreement.endsOn, { locale }) })
          : t("m73.franchise.since", { from })}
      </p>
      <h4 className="font-semibold">{t("m73.franchise.statements")}</h4>
      {own.length === 0 ? (
        <p>{t("m73.franchise.noStatements")}</p>
      ) : (
        <ul className="space-y-3">
          {own.map((row) => (
            <li key={row.id} className="space-y-1 border-s border-border-default ps-3">
              <div className="flex flex-wrap items-center gap-2">
                <span>
                  {t("m73.period", {
                    from: formatDate(row.periodFrom, { locale }),
                    to: formatDate(row.periodTo, { locale }),
                  })}
                </span>
                <Badge tone={STATEMENT[row.status].tone}>{t(STATEMENT[row.status].key)}</Badge>
                {corrected.has(row.id) && (
                  <Badge tone="warning">{t("m73.franchise.replaced")}</Badge>
                )}
                {row.correctsStatementId !== null && <Badge>{t("m73.franchise.correction")}</Badge>}
              </div>
              <p className="font-semibold">
                {t("m73.franchise.royalty", {
                  amount: formatMoney(row.royaltyMinor, row.currency, locale),
                })}
              </p>
              {agreement.basis === "percent_of_fees" && (
                <p className="text-body-sm text-text-secondary">
                  {t("m73.franchise.base", {
                    amount: formatMoney(row.baseMinor, row.currency, locale),
                  })}
                </p>
              )}
              <StatementActions statement={row} agreement={agreement} statements={statements} />
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}
