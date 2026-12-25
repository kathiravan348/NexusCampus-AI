import {
  CloseFinancialYearInputSchema,
  FinancialYearClosingSchema,
  FinancialYearSchema,
  type ClosingCurrency,
  type FinancialYear,
  type FinancialYearClosing,
  type JournalLine,
} from "@nexus/contracts";
import { mockDb } from "../db";
import { invalid, upsert } from "./m15Writes";
import { clash } from "./m18Setup";
import { MANAGE, openingsOf, ownBook } from "./m19Books";
import { addOpening } from "./m19Years";
import { get } from "./route";
import { appendAudit, json, readBody, writeRoute } from "./write";

/* Closing a financial year (NEX-808): the same sums, order and errors as `m19/closing.py`. */

type Balances = ReadonlyMap<string, number>;

const net = (lines: readonly JournalLine[]) => {
  const sums = new Map<string, number>();
  for (const line of lines) {
    sums.set(line.accountId, (sums.get(line.accountId) ?? 0) + line.debit - line.credit);
  }
  return sums;
};

function nextYear(year: FinancialYear) {
  const next = new Date(Date.parse(year.endsOn) + 86_400_000).toISOString().slice(0, 10);
  return mockDb.financialYears.find(
    (row) => row.institutionId === year.institutionId && row.startsOn === next,
  );
}

function unsettled(year: FinancialYear) {
  const ours = new Set(
    mockDb.learners.filter((l) => l.institutionId === year.institutionId).map((l) => l.id),
  );
  const invoices = mockDb.feeInvoices.filter((row) => ours.has(row.learnerId));
  const ids = new Set(invoices.map((row) => row.id));
  return {
    invoices: invoices.filter(
      (row) => ["issued", "part_paid"].includes(row.status) && row.issuedOn <= year.endsOn,
    ).length,
    refunds: mockDb.feeRefunds.filter(
      (row) =>
        ["requested", "approved"].includes(row.status) &&
        row.createdAt.slice(0, 10) <= year.endsOn &&
        mockDb.feePayments
          .find((payment) => payment.id === row.paymentId)
          ?.invoiceIds.some((id) => ids.has(id)),
    ).length,
  };
}

function closingOf(year: FinancialYear): FinancialYearClosing {
  const entries = mockDb.journalEntries.filter(
    (row) =>
      row.institutionId === year.institutionId &&
      row.postedOn >= year.startsOn &&
      row.postedOn <= year.endsOn,
  );
  const following = nextYear(year);
  const timeZone = mockDb.institutions.find((row) => row.id === year.institutionId)?.locale
    .timeZone;
  // "en-CA" writes a day as YYYY-MM-DD.
  const today = new Intl.DateTimeFormat("en-CA", { timeZone }).format(new Date());
  const accounts = new Map(mockDb.ledgerAccounts.map((row) => [row.id, row]));
  const code = (id: string) => accounts.get(id)?.code ?? "";
  const currencies = [...new Set(entries.map((row) => row.currency))].sort().map((currency) => {
    const lines = entries.filter((row) => row.currency === currency).flatMap((row) => row.lines);
    const balances = [...net(lines)].sort(([a], [b]) => code(a).localeCompare(code(b)));
    const ofKind = (kind: string) =>
      balances
        .filter(([id]) => accounts.get(id)?.kind === kind)
        .reduce((sum, [, value]) => sum + value, 0);
    const income = 0 - ofKind("income");
    const expense = ofKind("expense");
    return {
      currency,
      debit: lines.reduce((sum, line) => sum + line.debit, 0),
      credit: lines.reduce((sum, line) => sum + line.credit, 0),
      income,
      expense,
      result: income - expense,
      accounts: balances
        .filter(
          ([id, value]) =>
            value !== 0 && !["income", "expense"].includes(accounts.get(id)?.kind ?? ""),
        )
        .map(([accountId, balance]) => ({ accountId, balance })),
      nextYearHasOpening: following?.openingCurrencies.includes(currency) ?? false,
    };
  });
  return FinancialYearClosingSchema.parse({
    entryCount: entries.length,
    ended: year.endsOn < today,
    earlierYearOpen: mockDb.financialYears.some(
      (row) =>
        row.institutionId === year.institutionId &&
        row.status === "open" &&
        row.startsOn < year.startsOn,
    ),
    nextYearId: following?.id ?? null,
    unsettled: unsettled(year),
    currencies,
  });
}

/** What the next year starts with; the result is on the credit side of the chosen equity account. */
function carried(row: ClosingCurrency, resultAccountId: string | null): Balances {
  const balances = new Map(row.accounts.map((line) => [line.accountId, line.balance]));
  if (row.result !== 0 && resultAccountId !== null) {
    balances.set(resultAccountId, (balances.get(resultAccountId) ?? 0) - row.result);
  }
  return new Map([...balances].filter(([, balance]) => balance !== 0));
}

const same = (a: Balances, b: Balances) =>
  a.size === b.size && [...a].every(([id, value]) => b.get(id) === value);

export const m19ClosingHandlers = [
  get("/financial-years/:id/closing", MANAGE, ({ viewer, params }) => {
    const year = ownBook(viewer, mockDb.financialYears, params["id"]);
    if (year.status !== "open") clash("status", "The year is closed");
    return json(closingOf(year));
  }),
  writeRoute("post", "/financial-years/:id/close", MANAGE, async ({ viewer, request, params }) => {
    const input = await readBody(request, CloseFinancialYearInputSchema);
    const year = ownBook(viewer, mockDb.financialYears, params["id"]);
    if (year.status !== "open") clash("status", "The year is closed");
    const closing = closingOf(year);
    if (closing.earlierYearOpen) clash("earlierYearOpen", "Close the earlier year first");
    if (!closing.ended) clash("ended", "The year has not ended yet");
    const following = nextYear(year);
    if (!following) return clash("nextYearId", "Add the next year first");
    if (closing.entryCount !== input.entryCount) {
      clash("entryCount", "There are new entries in this year");
    }
    if (input.resultAccountId === null) {
      if (closing.currencies.some((row) => row.result !== 0)) {
        invalid("resultAccountId", "Choose the equity account for the result");
      }
    } else {
      const account = mockDb.ledgerAccounts.find((row) => row.id === input.resultAccountId);
      if (
        account?.institutionId !== year.institutionId ||
        account.kind !== "equity" ||
        !account.active
      ) {
        invalid("resultAccountId", "Choose an active equity account");
      }
    }
    const wanted = new Map(
      closing.currencies.map((row) => [row.currency, carried(row, input.resultAccountId)]),
    );
    for (const entry of openingsOf(following)) {
      if (!same(net(entry.lines), wanted.get(entry.currency) ?? new Map())) {
        clash("currencies", "The opening balances of the next year differ from this closing");
      }
    }
    const now = new Date().toISOString();
    const row = FinancialYearSchema.parse({
      ...year,
      status: "closed",
      closedAt: now,
      updatedAt: now,
    });
    mockDb.financialYears = upsert(mockDb.financialYears, row);
    for (const [currency, balances] of wanted) {
      if (balances.size === 0 || following.openingCurrencies.includes(currency)) continue;
      const lines = [...balances].map(([accountId, balance]) => ({
        accountId,
        debit: Math.max(balance, 0),
        credit: Math.max(-balance, 0),
      }));
      addOpening(nextYear(year)!, { currency, lines });
    }
    await appendAudit(viewer, {
      module: "M19",
      action: "m19.financialYear.closed",
      targetType: "financialYear",
      targetId: row.id,
      fields: ["status", "resultAccountId"],
    });
    return json(row);
  }),
];
