import { formatMoney, isPseudoLocale, SOURCE_LOCALE, useText } from "@nexus/i18n";
import { Pager, onPage, usePageState } from "../../app/Pager";
import { useLibraryFines, useLoans, useRenewLoan, useReturnLoan } from "@nexus/services";
import { Badge, EmptyState } from "@nexus/ui-core";
import { useRuntime } from "../../app/TenantRuntime";
import { LoadState, readFailed } from "../m35/MasteryList";
import { useCalendarDate } from "../m38/SupportPlanList";
import { useBorrowerName, useTitles } from "./BorrowerActivity";
import { CirculationActionButton } from "./CirculationActionButton";
import { IssueLoanForm } from "./IssueLoanForm";

const card = "space-y-1 rounded-md border border-border-default p-3";

/**
 * Circulation staff: issue a copy (offline too), every current loan (overdue first) with return and renew, and every
 * open fine. No returned-loan history.
 */
export function CirculationDesk() {
  const t = useText();
  const { locale } = useRuntime();
  const safe = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const day = useCalendarDate();
  const loans = useLoans(null, true);
  const fines = useLibraryFines(null, true);
  const loanPaging = usePageState();
  const finePaging = usePageState();
  const current = (loans.data?.items ?? [])
    .filter((row) => row.status === "active" || row.status === "overdue")
    .sort(
      (a, b) =>
        Number(b.status === "overdue") - Number(a.status === "overdue") ||
        a.dueOn.localeCompare(b.dueOn),
    );
  const open = (fines.data?.items ?? []).filter((row) => row.status === "open");
  const loansShown = onPage(current, loanPaging);
  const finesShown = onPage(open, finePaging);
  const { ofCopy } = useTitles(loansShown.map((row) => row.copyId));
  const { name } = useBorrowerName([
    ...[...loansShown, ...finesShown].map((row) => row.borrowerProfileId),
  ]);
  const giveBack = useReturnLoan();
  const renew = useRenewLoan();

  if (readFailed(loans) || readFailed(fines))
    return (
      <LoadState
        retry={() => {
          void loans.refetch();
          void fines.refetch();
        }}
      />
    );
  if (!loans.data || !fines.data) return <LoadState />;
  const totals = new Map<string, number>();
  for (const row of open) totals.set(row.currency, (totals.get(row.currency) ?? 0) + row.amount);
  const borrowers = [...new Set([...current, ...open].map((row) => row.borrowerProfileId))];
  const who = (id: string) => name(id, borrowers.indexOf(id));

  return (
    <div className="space-y-6">
      <IssueLoanForm />
      <section className="space-y-2">
        <h2 className="text-section-title font-semibold">{t("m39.desk.loans")}</h2>
        {current.length === 0 ? (
          <EmptyState title={t("m39.desk.noLoans")} />
        ) : (
          <ul className="space-y-2">
            {loansShown.map((row) => (
              <li key={row.id} className={card}>
                <p className="break-words font-semibold">{ofCopy(row.copyId)}</p>
                <p>{who(row.borrowerProfileId)}</p>
                <p className="text-body-sm text-text-secondary">
                  {t("m39.desk.due", { date: day(row.dueOn) })}
                </p>
                <Badge tone={row.status === "overdue" ? "danger" : "info"}>
                  {t(`m39.loanStatus.${row.status}`)}
                </Badge>
                <div className="flex flex-wrap gap-2">
                  <CirculationActionButton
                    label={t("m39.loan.return")}
                    confirm={t("m39.loan.returnConfirm")}
                    conflict="m39.loan.conflict"
                    run={() => giveBack.mutateAsync({ loanId: row.id })}
                  />
                  {row.status === "active" && (
                    <CirculationActionButton
                      label={t("m39.loan.renew")}
                      conflict="m39.loan.renewConflict"
                      run={() => renew.mutateAsync({ loanId: row.id })}
                    />
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
        <Pager state={loanPaging} data={{ total: current.length }} loading={false} />
      </section>
      <section className="space-y-2">
        <h2 className="text-section-title font-semibold">{t("m39.desk.fines")}</h2>
        {open.length === 0 ? (
          <EmptyState title={t("m39.desk.noFines")} />
        ) : (
          <>
            {[...totals].map(([currency, amount]) => (
              <p key={currency} className="font-semibold">
                {t("m39.desk.total", { amount: formatMoney(amount, currency, safe) })}
              </p>
            ))}
            <ul className="space-y-2">
              {finesShown.map((row) => (
                <li key={row.id} className={card}>
                  <p className="font-semibold">{formatMoney(row.amount, row.currency, safe)}</p>
                  <p>{who(row.borrowerProfileId)}</p>
                  <p className="text-body-sm text-text-secondary">
                    {t(`m39.fineReason.${row.reason}`)}
                  </p>
                </li>
              ))}
            </ul>
            <Pager state={finePaging} data={{ total: open.length }} loading={false} />
          </>
        )}
      </section>
    </div>
  );
}
