import { z } from "zod";
import { JournalLineSchema, LedgerAccountSchema } from "./accounting";
import {
  CurrencyCodeSchema,
  IdSchema,
  IsoDateSchema,
  MinorUnitsSchema,
  UtcDateTimeSchema,
} from "./common";

/** M19 financial years, opening balances and ledger account setup (NEX-808). */

const { institutionId, code, name, kind, parentId, active } = LedgerAccountSchema.shape;
/** `POST /ledger-accounts` and `PUT /ledger-accounts/{id}`. */
export const LedgerAccountInputSchema = z.strictObject({
  institutionId,
  code,
  name,
  kind,
  parentId,
  active,
});
export type LedgerAccountInput = z.infer<typeof LedgerAccountInputSchema>;

const yearFields = {
  institutionId: IdSchema,
  name: z.string().trim().min(1).max(40),
  startsOn: IsoDateSchema,
  endsOn: IsoDateSchema,
};
const DAY = 86_400_000;

/** `POST /financial-years` and `PUT /financial-years/{id}`. */
export const FinancialYearInputSchema = z.strictObject(yearFields).refine(
  ({ startsOn, endsOn }) => {
    const days = (Date.parse(endsOn) - Date.parse(startsOn)) / DAY;
    return days > 0 && days < 550;
  },
  { message: "A year ends after it starts and has at most 550 days", path: ["endsOn"] },
);
export type FinancialYearInput = z.infer<typeof FinancialYearInputSchema>;

export const FinancialYearStatusSchema = z.enum(["open", "closed"]);
export type FinancialYearStatus = z.infer<typeof FinancialYearStatusSchema>;

export const FinancialYearSchema = z.strictObject({
  ...yearFields,
  id: IdSchema,
  tenantId: IdSchema,
  status: FinancialYearStatusSchema,
  /** Currencies that have opening balances in this year. */
  openingCurrencies: z.array(CurrencyCodeSchema),
  closedAt: UtcDateTimeSchema.nullable(),
  createdAt: UtcDateTimeSchema,
  updatedAt: UtcDateTimeSchema,
});
export type FinancialYear = z.infer<typeof FinancialYearSchema>;

/** `POST /financial-years/{id}/opening-balances`: one balanced entry per currency on the first day. */
export const OpeningBalancesInputSchema = z
  .strictObject({
    currency: CurrencyCodeSchema,
    lines: z.array(JournalLineSchema).min(2).max(500),
  })
  .refine(({ lines }) => lines.reduce((sum, line) => sum + line.debit - line.credit, 0) === 0, {
    message: "Debit and credit are not equal",
    path: ["lines"],
  })
  .refine(({ lines }) => new Set(lines.map((line) => line.accountId)).size === lines.length, {
    message: "An account is there twice",
    path: ["lines"],
  });
export type OpeningBalancesInput = z.infer<typeof OpeningBalancesInputSchema>;

const count = z.int().min(0);

export const ClosingCurrencySchema = z.strictObject({
  currency: CurrencyCodeSchema,
  debit: MinorUnitsSchema.min(0),
  credit: MinorUnitsSchema.min(0),
  income: MinorUnitsSchema,
  expense: MinorUnitsSchema,
  /** Income less expense; goes to the chosen equity account. */
  result: MinorUnitsSchema,
  /** Debit less credit of asset, liability and equity accounts, so a liability is below zero. */
  accounts: z.array(z.strictObject({ accountId: IdSchema, balance: MinorUnitsSchema })),
  nextYearHasOpening: z.boolean(),
});
export type ClosingCurrency = z.infer<typeof ClosingCurrencySchema>;

/** `GET /financial-years/{id}/closing`: what a closing would carry forward, and what still waits. */
export const FinancialYearClosingSchema = z.strictObject({
  entryCount: count,
  /** The last day has passed at the institution; before that a year cannot be closed. */
  ended: z.boolean(),
  earlierYearOpen: z.boolean(),
  nextYearId: IdSchema.nullable(),
  /** Open fee invoices and undecided or unpaid refunds; shown, never a reason to refuse. */
  unsettled: z.strictObject({ invoices: count, refunds: count }),
  currencies: z.array(ClosingCurrencySchema),
});
export type FinancialYearClosing = z.infer<typeof FinancialYearClosingSchema>;

/** `POST /financial-years/{id}/close`: refused when the number of entries is not the one seen. */
export const CloseFinancialYearInputSchema = z.strictObject({
  entryCount: count,
  resultAccountId: IdSchema.nullable(),
});
export type CloseFinancialYearInput = z.infer<typeof CloseFinancialYearInputSchema>;
