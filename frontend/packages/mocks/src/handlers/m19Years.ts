import {
  FinancialYearInputSchema,
  FinancialYearSchema,
  JournalEntrySchema,
  LedgerAccountInputSchema,
  LedgerAccountSchema,
  OpeningBalancesInputSchema,
  pageSchema,
  type FinancialYear,
  type FinancialYearInput,
  type JournalEntry,
  type LedgerAccount,
  type LedgerAccountInput,
  type OpeningBalancesInput,
} from "@nexus/contracts";
import type { Viewer } from "../context";
import { mockDb } from "../db";
import { allowedAt } from "./m02Granting";
import { invalid, upsert } from "./m15Writes";
import { clash } from "./m18Setup";
import { enter, MANAGE, openingOf, ownBook } from "./m19Books";
import { get, list } from "./route";
import { appendAudit, json, newId, readBody, writeRoute } from "./write";

/* Ledger accounts, years and opening balances (NEX-808): the order and errors of `m19/accounts.py` and `years.py`. */

function checkParent(input: LedgerAccountInput, id: string | null) {
  const seen = new Set<string | null>([id]);
  for (let above = input.parentId; above !== null;) {
    const parent = mockDb.ledgerAccounts.find((row) => row.id === above);
    if (
      !parent ||
      seen.has(parent.id) ||
      parent.institutionId !== input.institutionId ||
      parent.kind !== input.kind
    ) {
      return invalid("parentId", "Choose another account of the same type");
    }
    seen.add(parent.id);
    above = parent.parentId;
  }
}

function saveAccount(viewer: Viewer, input: LedgerAccountInput, id: string | null): LedgerAccount {
  const old = id === null ? null : ownBook(viewer, mockDb.ledgerAccounts, id);
  if (!old) enter(viewer, input.institutionId);
  else if (old.institutionId !== input.institutionId) {
    invalid("institutionId", "It stays in its institution");
  }
  const taken = mockDb.ledgerAccounts.some(
    (row) =>
      row.institutionId === input.institutionId && row.id !== old?.id && row.code === input.code,
  );
  if (taken) clash("code", "This code already exists in the institution");
  checkParent(input, id);
  if (
    old &&
    old.kind !== input.kind &&
    (mockDb.ledgerAccounts.some((row) => row.parentId === old.id) ||
      mockDb.journalEntries.some((row) => row.lines.some((line) => line.accountId === old.id)))
  ) {
    clash("kind", "The type stays once the account is used");
  }
  const row = LedgerAccountSchema.parse({
    ...input,
    id: old?.id ?? newId("acc"),
    tenantId: viewer.tenantId,
  });
  mockDb.ledgerAccounts = upsert(mockDb.ledgerAccounts, row);
  return row;
}

function saveYear(viewer: Viewer, input: FinancialYearInput, id: string | null): FinancialYear {
  const old = id === null ? null : ownBook(viewer, mockDb.financialYears, id);
  if (!old) enter(viewer, input.institutionId);
  else if (old.institutionId !== input.institutionId) {
    invalid("institutionId", "It stays in its institution");
  }
  const others = mockDb.financialYears.filter(
    (row) => row.institutionId === input.institutionId && row.id !== old?.id,
  );
  if (old && (old.startsOn !== input.startsOn || old.endsOn !== input.endsOn)) {
    if (old.status !== "open") clash("status", "The year is closed");
    if (old.openingCurrencies.length > 0) {
      clash("startsOn", "The dates stay once the year has opening balances");
    }
  }
  if (others.some((row) => input.startsOn <= row.endsOn && input.endsOn >= row.startsOn)) {
    clash("startsOn", "The dates overlap another year");
  }
  if (
    old?.status !== "closed" &&
    others.some((row) => row.status === "closed" && row.startsOn > input.startsOn)
  ) {
    clash("startsOn", "A later year is closed already");
  }
  const now = new Date().toISOString();
  const row = FinancialYearSchema.parse({
    ...(old ?? {
      id: newId("fyr"),
      tenantId: viewer.tenantId,
      status: "open",
      openingCurrencies: [],
      closedAt: null,
      createdAt: now,
    }),
    ...input,
    updatedAt: now,
  });
  mockDb.financialYears = upsert(mockDb.financialYears, row);
  return row;
}

/** Stores the opening balances of a year in one currency. */
export function addOpening(year: FinancialYear, input: OpeningBalancesInput): JournalEntry {
  const entry = JournalEntrySchema.parse({
    ...input,
    id: `je-${globalThis.crypto.randomUUID()}`,
    tenantId: year.tenantId,
    institutionId: year.institutionId,
    postedOn: year.startsOn,
    reference: `OPENING ${year.name}`,
    source: "manual",
    createdAt: new Date().toISOString(),
  });
  mockDb.journalEntries.unshift(entry);
  openingOf.set(entry.id, year.id);
  mockDb.financialYears = upsert(mockDb.financialYears, {
    ...year,
    openingCurrencies: [...year.openingCurrencies, input.currency].sort(),
  });
  return entry;
}

function openBalances(viewer: Viewer, id: string | undefined, input: OpeningBalancesInput) {
  const year = ownBook(viewer, mockDb.financialYears, id);
  if (year.status !== "open") clash("status", "The year is closed");
  if (year.openingCurrencies.includes(input.currency)) {
    clash("currency", "This year has opening balances in this currency");
  }
  input.lines.forEach(({ accountId }, index) => {
    const account = mockDb.ledgerAccounts.find((row) => row.id === accountId);
    if (
      account?.institutionId !== year.institutionId ||
      !account.active ||
      !["asset", "liability", "equity"].includes(account.kind)
    ) {
      invalid(`lines.${index}.accountId`, "Choose an active asset, liability or equity account");
    }
  });
  return addOpening(year, input);
}

const audited = (
  viewer: Viewer,
  action: string,
  targetType: string,
  targetId: string,
  fields: string[],
) => appendAudit(viewer, { module: "M19", action: `m19.${action}`, targetType, targetId, fields });

export const m19YearHandlers = [
  writeRoute("post", "/ledger-accounts", MANAGE, async ({ viewer, request }) => {
    const input = await readBody(request, LedgerAccountInputSchema);
    const row = saveAccount(viewer, input, null);
    await audited(viewer, "ledgerAccount.created", "ledgerAccount", row.id, Object.keys(input));
    return json(row, 201);
  }),
  writeRoute("put", "/ledger-accounts/:id", MANAGE, async ({ viewer, request, params }) => {
    const input = await readBody(request, LedgerAccountInputSchema);
    const row = saveAccount(viewer, input, params["id"] ?? "");
    await audited(viewer, "ledgerAccount.updated", "ledgerAccount", row.id, Object.keys(input));
    return json(row);
  }),
  get("/financial-years", { module: "M19", permission: "m19.accounts.read" }, (ctx) =>
    list(
      ctx,
      mockDb.financialYears
        .filter((row) => allowedAt(ctx.viewer, "m19.accounts.read", row.institutionId, null))
        .sort((a, b) => b.startsOn.localeCompare(a.startsOn)),
      pageSchema(FinancialYearSchema),
    ),
  ),
  writeRoute("post", "/financial-years", MANAGE, async ({ viewer, request }) => {
    const input = await readBody(request, FinancialYearInputSchema);
    const row = saveYear(viewer, input, null);
    await audited(viewer, "financialYear.created", "financialYear", row.id, Object.keys(input));
    return json(row, 201);
  }),
  writeRoute("put", "/financial-years/:id", MANAGE, async ({ viewer, request, params }) => {
    const input = await readBody(request, FinancialYearInputSchema);
    const row = saveYear(viewer, input, params["id"] ?? "");
    await audited(viewer, "financialYear.updated", "financialYear", row.id, Object.keys(input));
    return json(row);
  }),
  writeRoute(
    "post",
    "/financial-years/:id/opening-balances",
    MANAGE,
    async ({ viewer, request, params }) => {
      const input = await readBody(request, OpeningBalancesInputSchema);
      const row = openBalances(viewer, params["id"], input);
      await audited(viewer, "openingBalances.created", "journalEntry", row.id, Object.keys(input));
      return json(row, 201);
    },
  ),
];
