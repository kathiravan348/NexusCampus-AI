import type { Hold, LibraryFine, Loan, ReadingRecommendation } from "@nexus/contracts";
import {
  formatDate,
  formatDateTime,
  formatMoney,
  formatNumber,
  isPseudoLocale,
  SOURCE_LOCALE,
  useText,
} from "@nexus/i18n";
import {
  useCatalogueRecords,
  useHolds,
  useLearners,
  useLibraryCopies,
  useLibraryFines,
  useLoans,
  useMe,
  usePeople,
  useCancelHold,
  useReadingRecommendations,
  useRenewLoan,
} from "@nexus/services";
import { Badge, EmptyState } from "@nexus/ui-core";
import type { ReactElement } from "react";
import { useRuntime } from "../../app/TenantRuntime";
import { LoadState, readFailed } from "../m35/MasteryList";
import { useCalendarDate } from "../m38/SupportPlanList";
import { CirculationActionButton } from "./CirculationActionButton";

/** "You" for the viewer's own borrower profiles, a learner's name, else a numbered borrower. */
export function useBorrowerName() {
  const t = useText();
  const me = useMe();
  const learners = useLearners();
  const people = usePeople();
  const own = new Set(
    (me.data?.roleProfiles ?? [])
      .filter((p) => p.tenantId === me.data?.user.tenantId && ["learner", "staff"].includes(p.kind))
      .map((p) => p.id),
  );
  const names = new Map(people.data?.items.map((p) => [p.id, p.legalName]));
  const byProfile = new Map(
    learners.data?.items.map((l) => [l.roleProfileId, names.get(l.personId)]),
  );
  const name = (profileId: string, index: number) =>
    own.has(profileId)
      ? t("m39.mine.you")
      : (byProfile.get(profileId) ?? t("m39.borrower.number", { number: index + 1 }));
  const manage = me.data?.permissions.includes("m39.circulation.manage") ?? false;
  return { own, manage, name };
}

/** Record title for a loan's copy or a hold's / suggestion's record. */
export function useTitles() {
  const t = useText();
  const records = useCatalogueRecords();
  const copies = useLibraryCopies();
  const titles = new Map(records.data?.items.map((r) => [r.id, r.title]));
  const copyRecord = new Map(copies.data?.items.map((c) => [c.id, c.recordId]));
  const title = (recordId: string | undefined) =>
    (recordId && titles.get(recordId)) ?? t("m39.mine.unknownTitle");
  return { title, ofCopy: (copyId: string) => title(copyRecord.get(copyId)) };
}

const LOAN_TONE = {
  active: "info",
  overdue: "danger",
  returned: "neutral",
  lost: "danger",
} as const;
const card = "space-y-1 rounded-md border border-border-default p-3";

/** The viewer's loans, holds, fines and AI suggestions; a guardian sees a child's current loans and fines only. */
export function BorrowerActivity() {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const safe = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const day = useCalendarDate();
  const { own, manage, name } = useBorrowerName();
  const { title, ofCopy } = useTitles();
  const loans = useLoans();
  const holds = useHolds();
  const fines = useLibraryFines();
  const suggestions = useReadingRecommendations();
  const renew = useRenewLoan();
  const cancelHold = useCancelHold();
  const queries = [loans, holds, fines, suggestions];

  if (queries.some(readFailed))
    return <LoadState retry={() => queries.forEach((q) => void q.refetch())} />;
  if (!loans.data || !holds.data || !fines.data || !suggestions.data) return <LoadState />;
  // Circulation staff read every borrower; here they see only their own rows (the desk shows the rest).
  const mine = (row: { borrowerProfileId: string }) => !manage || own.has(row.borrowerProfileId);
  const ownOnly = (row: { borrowerProfileId: string }) => own.has(row.borrowerProfileId);
  const rows = {
    loans: loans.data.items.filter(mine),
    holds: holds.data.items.filter(ownOnly),
    fines: fines.data.items.filter(mine),
    suggestions: suggestions.data.items.filter(ownOnly),
  };
  const borrowers = [
    ...new Set(Object.values(rows).flatMap((list) => list.map((row) => row.borrowerProfileId))),
  ].sort((a, b) => Number(own.has(b)) - Number(own.has(a)));
  if (borrowers.length === 0) return <EmptyState title={t("m39.mine.empty")} />;
  const of = <T extends { borrowerProfileId: string }>(list: readonly T[], id: string) =>
    list.filter((row) => row.borrowerProfileId === id);

  const loan = (row: Loan) => (
    <li key={row.id} className={card}>
      <p className="break-words font-semibold">{ofCopy(row.copyId)}</p>
      <Badge tone={LOAN_TONE[row.status]}>{t(`m39.loanStatus.${row.status}`)}</Badge>
      <p className="text-body-sm text-text-secondary">
        {t("m39.loan.dates", {
          issued: formatDate(row.issuedAt, { locale: safe, timeZone }),
          due: day(row.dueOn),
        })}
      </p>
      {row.returnedAt && (
        <p className="text-body-sm text-text-secondary">
          {t("m39.loan.returned", { date: formatDate(row.returnedAt, { locale: safe, timeZone }) })}
        </p>
      )}
      {row.status === "active" && own.has(row.borrowerProfileId) && (
        <CirculationActionButton
          label={t("m39.loan.renew")}
          conflict="m39.loan.renewConflict"
          run={() => renew.mutateAsync({ loanId: row.id })}
        />
      )}
    </li>
  );
  const hold = (row: Hold) => (
    <li key={row.id} className={card}>
      <p className="break-words font-semibold">{title(row.recordId)}</p>
      <Badge tone={row.status === "ready" ? "success" : "neutral"}>
        {t(`m39.holdStatus.${row.status}`)}
      </Badge>
      {row.status === "waiting" && (
        <p>{t("m39.hold.position", { position: formatNumber(row.position, safe) })}</p>
      )}
      {row.readyUntil && (
        <p>
          {t("m39.hold.readyUntil", {
            time: formatDateTime(row.readyUntil, { locale: safe, timeZone }),
          })}
        </p>
      )}
      {(row.status === "waiting" || row.status === "ready") && own.has(row.borrowerProfileId) && (
        <CirculationActionButton
          label={t("m39.hold.cancel")}
          confirm={t("m39.hold.cancelConfirm")}
          conflict="m39.hold.conflict"
          run={() => cancelHold.mutateAsync({ holdId: row.id })}
        />
      )}
    </li>
  );
  const fine = (row: LibraryFine) => (
    <li key={row.id} className={card}>
      <p className="font-semibold">{formatMoney(row.amount, row.currency, safe)}</p>
      <p>{t(`m39.fineReason.${row.reason}`)}</p>
      <Badge tone={row.status === "open" ? "warning" : "neutral"}>
        {t(`m39.fineStatus.${row.status}`)}
      </Badge>
    </li>
  );
  const suggestion = (row: ReadingRecommendation) => (
    <li key={row.recordId} className={card}>
      <Badge tone="info">{t("m39.suggestion.ai")}</Badge>
      <p className="break-words font-semibold">{title(row.recordId)}</p>
      <p className="break-words">{t("m39.suggestion.reason", { reason: row.reason })}</p>
    </li>
  );
  const section = <T,>(heading: string, list: readonly T[], render: (row: T) => ReactElement) =>
    list.length > 0 && (
      <section className="space-y-2">
        <h3 className="font-semibold text-text-primary">{heading}</h3>
        <ul className="space-y-2">{list.map(render)}</ul>
      </section>
    );

  return (
    <div className="space-y-6">
      {borrowers.map((id, index) => (
        <section key={id} aria-labelledby={`m39-borrower-${id}`} className="space-y-3">
          <h2 id={`m39-borrower-${id}`} className="text-section-title font-semibold">
            {name(id, index)}
          </h2>
          {section(t("m39.mine.loans"), of(rows.loans, id), loan)}
          {section(t("m39.mine.holds"), of(rows.holds, id), hold)}
          {section(t("m39.mine.fines"), of(rows.fines, id), fine)}
          {section(t("m39.mine.suggestions"), of(rows.suggestions, id), suggestion)}
        </section>
      ))}
    </div>
  );
}
