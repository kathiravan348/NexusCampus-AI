import { z } from "zod";
import {
  CurrencyCodeSchema,
  IdSchema,
  IsoDateSchema,
  MinorUnitsSchema,
  UtcDateTimeSchema,
} from "./common";
import { PageQuerySchema } from "./page";

/**
 * M56 campus card & wallet contracts (NEX-499, D192 rule 3): cards, one wallet per holder and currency, an append-only
 * ledger whose balance the server computes, provider-neutral top-ups, guardian spending limits and access-control taps
 * recorded offline by card readers (L3). M54 canteen and M55 store spend from the wallet.
 *
 * Amounts are integer minor units with a currency (as M18). A card or bank number never appears in a contract:
 * payments carry a provider name and the provider's reference only (D140 rule 1, D192 rule 3).
 */

const at = (value: string) => Date.parse(value);
const trimmed = (max: number) => z.string().trim().min(1).max(max);
const issue = (ctx: z.RefinementCtx, path: string, message: string) =>
  ctx.addIssue({ code: "custom", path: [path], message });
const checkTimestamps = (ctx: z.RefinementCtx, v: { createdAt: string; updatedAt: string }) => {
  if (at(v.updatedAt) < at(v.createdAt)) issue(ctx, "updatedAt", "updatedAt is before createdAt");
};
const NonNegativeSchema = MinorUnitsSchema.min(0);

export const CardHolderKindSchema = z.enum(["learner", "staff"]);
export type CardHolderKind = z.infer<typeof CardHolderKindSchema>;

export const CampusCardSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    holderKind: CardHolderKindSchema,
    /** Role profile id of the holder. */
    holderRefId: IdSchema,
    cardNumberLast4: z.string().regex(/^\d{4}$/, { message: "Only the last four digits" }),
    form: z.enum(["physical", "virtual"]),
    status: z.enum(["active", "lost", "blocked", "expired"]),
    issuedOn: IsoDateSchema,
    expiresOn: IsoDateSchema.nullable(),
    createdAt: UtcDateTimeSchema,
    updatedAt: UtcDateTimeSchema,
  })
  .superRefine((card, ctx) => {
    if (card.expiresOn !== null && card.expiresOn <= card.issuedOn) {
      issue(ctx, "expiresOn", "expiresOn must be after issuedOn");
    }
    checkTimestamps(ctx, card);
  });
export type CampusCard = z.infer<typeof CampusCardSchema>;

/** Body of `POST /campus-cards/search`: the digits travel in a body and never in an address (NEX-923). */
export const CampusCardSearchSchema = z.strictObject({
  ...PageQuerySchema.shape,
  cardNumberLast4: CampusCardSchema.shape.cardNumberLast4,
  status: CampusCardSchema.shape.status.optional(),
});
export type CampusCardSearch = z.input<typeof CampusCardSearchSchema>;

export const CampusCardReplaceInputSchema = z.strictObject({
  cardNumberLast4: CampusCardSchema.shape.cardNumberLast4.length(4),
  form: CampusCardSchema.shape.form,
  expiresOn: CampusCardSchema.shape.expiresOn,
});
export type CampusCardReplaceInput = z.infer<typeof CampusCardReplaceInputSchema>;

export const CampusCardIssueInputSchema = CampusCardReplaceInputSchema.extend({
  holderKind: CardHolderKindSchema,
  holderRefId: IdSchema,
});
export type CampusCardIssueInput = z.infer<typeof CampusCardIssueInputSchema>;

/** One wallet per holder and currency. `balance` is computed by the server from the ledger, never written. */
export const WalletSchema = z.strictObject({
  id: IdSchema,
  tenantId: IdSchema,
  holderKind: CardHolderKindSchema,
  holderRefId: IdSchema,
  currency: CurrencyCodeSchema,
  balance: NonNegativeSchema,
  status: z.enum(["active", "frozen", "closed"]),
  lowBalanceAlert: NonNegativeSchema.nullable(),
  updatedAt: UtcDateTimeSchema,
});
export type Wallet = z.infer<typeof WalletSchema>;

/** Body of `POST /wallets/search`: wallets whose holder has an active card that ends in these digits (NEX-924). */
export const WalletSearchSchema = z.strictObject({
  ...PageQuerySchema.shape,
  cardNumberLast4: CampusCardSchema.shape.cardNumberLast4,
  status: WalletSchema.shape.status.optional(),
});
export type WalletSearch = z.input<typeof WalletSearchSchema>;

export const WalletOpenInputSchema = WalletSchema.pick({
  holderKind: true,
  holderRefId: true,
  currency: true,
  lowBalanceAlert: true,
});
export type WalletOpenInput = z.infer<typeof WalletOpenInputSchema>;

export const WalletBulkOpenInputSchema = WalletOpenInputSchema.pick({
  holderKind: true,
  currency: true,
}).extend({
  holderRefIds: z
    .array(IdSchema)
    .min(1)
    .max(200)
    .refine((ids) => new Set(ids).size === ids.length, { message: "Holder ids must be unique" }),
});
export type WalletBulkOpenInput = z.infer<typeof WalletBulkOpenInputSchema>;

export const WalletBulkOpenResultSchema = z.strictObject({
  opened: z.array(WalletSchema),
  skippedHolderRefIds: z.array(IdSchema),
});
export type WalletBulkOpenResult = z.infer<typeof WalletBulkOpenResultSchema>;

export const WalletEntryKindSchema = z.enum([
  "top_up",
  "purchase",
  "refund",
  "reversal",
  "adjustment",
  "transfer_in",
  "transfer_out",
]);
export type WalletEntryKind = z.infer<typeof WalletEntryKindSchema>;

export const WalletSourceModuleSchema = z.enum(["M54", "M55", "M56", "M64", "M66"]);
export type WalletSourceModule = z.infer<typeof WalletSourceModuleSchema>;

const CREDIT_KINDS = new Set<WalletEntryKind>(["top_up", "refund", "transfer_in"]);
const DEBIT_KINDS = new Set<WalletEntryKind>(["purchase", "transfer_out"]);

/** Ledger entry (append-only). A refund or correction is a new entry; a reversal points at the entry it undoes. */
export const WalletEntrySchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    walletId: IdSchema,
    kind: WalletEntryKindSchema,
    /** Never 0; positive for credits, negative for purchases and transfers out. */
    amount: MinorUnitsSchema,
    currency: CurrencyCodeSchema,
    balanceAfter: NonNegativeSchema,
    sourceModule: WalletSourceModuleSchema.nullable(),
    sourceRefId: IdSchema.nullable(),
    /** Set iff `reversal`. */
    reversesEntryId: IdSchema.nullable(),
    at: UtcDateTimeSchema,
    /** Null for self-service (a guardian's online top-up). */
    recordedByStaffProfileId: IdSchema.nullable(),
    /** Set for an offline POS sale (L3). */
    clientId: z.uuid().nullable(),
    deviceId: IdSchema.nullable(),
  })
  .superRefine((entry, ctx) => {
    if (entry.amount === 0) issue(ctx, "amount", "amount must not be 0");
    if (CREDIT_KINDS.has(entry.kind) && entry.amount < 0)
      issue(ctx, "amount", "A credit must be positive");
    if (DEBIT_KINDS.has(entry.kind) && entry.amount > 0)
      issue(ctx, "amount", "A debit must be negative");
    if ((entry.sourceModule === null) !== (entry.sourceRefId === null)) {
      issue(ctx, "sourceRefId", "sourceModule and sourceRefId are set together");
    }
    if ((entry.kind === "reversal") !== (entry.reversesEntryId !== null)) {
      issue(ctx, "reversesEntryId", "reversesEntryId is set iff a reversal");
    }
    if (entry.reversesEntryId === entry.id)
      issue(ctx, "reversesEntryId", "An entry cannot reverse itself");
  });
export type WalletEntry = z.infer<typeof WalletEntrySchema>;

export const TopUpStatusSchema = z.enum(["pending", "succeeded", "failed", "refunded"]);
export type TopUpStatus = z.infer<typeof TopUpStatusSchema>;

/** A payment into a wallet through an outside provider; only the provider's reference is kept. */
export const TopUpSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    walletId: IdSchema,
    amount: MinorUnitsSchema.min(1).max(10_000_000),
    currency: CurrencyCodeSchema,
    payerPersonId: IdSchema,
    provider: trimmed(40),
    providerReference: trimmed(100),
    status: TopUpStatusSchema,
    /** Set iff `succeeded` or `refunded`. */
    walletEntryId: IdSchema.nullable(),
    createdAt: UtcDateTimeSchema,
    updatedAt: UtcDateTimeSchema,
  })
  .superRefine((topUp, ctx) => {
    const posted = topUp.status === "succeeded" || topUp.status === "refunded";
    if (posted !== (topUp.walletEntryId !== null)) {
      issue(ctx, "walletEntryId", "walletEntryId is set iff succeeded or refunded");
    }
    checkTimestamps(ctx, topUp);
  });
export type TopUp = z.infer<typeof TopUpSchema>;

export const SpendingCategorySchema = z.enum(["canteen", "store", "trips", "events", "other"]);
export type SpendingCategory = z.infer<typeof SpendingCategorySchema>;

/** Limits a guardian sets on their child's wallet. */
export const SpendingLimitSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    walletId: IdSchema,
    setByGuardianPersonId: IdSchema,
    dailyLimit: NonNegativeSchema.nullable(),
    weeklyLimit: NonNegativeSchema.nullable(),
    currency: CurrencyCodeSchema,
    blockedCategories: z.array(SpendingCategorySchema).max(5),
    updatedAt: UtcDateTimeSchema,
  })
  .superRefine((limit, ctx) => {
    if (
      limit.dailyLimit !== null &&
      limit.weeklyLimit !== null &&
      limit.dailyLimit > limit.weeklyLimit
    ) {
      issue(ctx, "dailyLimit", "dailyLimit is above weeklyLimit");
    }
    if (new Set(limit.blockedCategories).size !== limit.blockedCategories.length) {
      issue(ctx, "blockedCategories", "blockedCategories must be unique");
    }
  });
export type SpendingLimit = z.infer<typeof SpendingLimitSchema>;

export const AccessDeniedReasonSchema = z.enum([
  "card_blocked",
  "out_of_hours",
  "not_permitted",
  "unknown_card",
]);
export type AccessDeniedReason = z.infer<typeof AccessDeniedReasonSchema>;

/** A card tap at a door or turnstile (L3, append-only). */
export const AccessTapSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    cardId: IdSchema,
    readerId: IdSchema,
    at: UtcDateTimeSchema,
    result: z.enum(["granted", "denied"]),
    /** Set iff `denied`. */
    deniedReason: AccessDeniedReasonSchema.nullable(),
    clientId: z.uuid(),
    deviceId: IdSchema.nullable(),
  })
  .refine((tap) => (tap.result === "denied") === (tap.deniedReason !== null), {
    message: "deniedReason is set iff denied",
    path: ["deniedReason"],
  });
export type AccessTap = z.infer<typeof AccessTapSchema>;

export const TopUpInputSchema = z.strictObject({
  amount: TopUpSchema.shape.amount,
  currency: TopUpSchema.shape.currency,
  provider: TopUpSchema.shape.provider,
  providerReference: TopUpSchema.shape.providerReference,
});
export type TopUpInput = z.infer<typeof TopUpInputSchema>;

export const SpendingLimitInputSchema = z
  .strictObject({
    dailyLimit: SpendingLimitSchema.shape.dailyLimit,
    weeklyLimit: SpendingLimitSchema.shape.weeklyLimit,
    blockedCategories: SpendingLimitSchema.shape.blockedCategories,
  })
  .superRefine((limit, ctx) => {
    if (
      limit.dailyLimit !== null &&
      limit.weeklyLimit !== null &&
      limit.dailyLimit > limit.weeklyLimit
    ) {
      issue(ctx, "dailyLimit", "dailyLimit is above weeklyLimit");
    }
    if (new Set(limit.blockedCategories).size !== limit.blockedCategories.length) {
      issue(ctx, "blockedCategories", "blockedCategories must be unique");
    }
  });
export type SpendingLimitInput = z.infer<typeof SpendingLimitInputSchema>;

export const WalletStatusInputSchema = z.strictObject({ status: z.enum(["active", "frozen"]) });
export type WalletStatusInput = z.infer<typeof WalletStatusInputSchema>;

export const WalletEntryInputSchema = z
  .strictObject({
    kind: z.enum(["adjustment", "refund", "reversal"]),
    amount: MinorUnitsSchema,
    reversesEntryId: IdSchema.nullable(),
  })
  .superRefine((entry, ctx) => {
    if (entry.amount === 0 || (entry.kind === "refund" && entry.amount < 0)) {
      issue(ctx, "amount", "Invalid amount");
    }
    if ((entry.kind === "reversal") !== (entry.reversesEntryId !== null)) {
      issue(ctx, "reversesEntryId", "reversesEntryId is set iff a reversal");
    }
  });
export type WalletEntryInput = z.infer<typeof WalletEntryInputSchema>;

export const AccessTapInputSchema = z
  .strictObject({
    cardId: AccessTapSchema.shape.cardId,
    readerId: AccessTapSchema.shape.readerId,
    at: AccessTapSchema.shape.at,
    result: AccessTapSchema.shape.result,
    deniedReason: AccessTapSchema.shape.deniedReason,
    clientId: AccessTapSchema.shape.clientId,
    deviceId: IdSchema,
  })
  .refine((tap) => (tap.result === "denied") === (tap.deniedReason !== null), {
    message: "deniedReason is set iff denied",
    path: ["deniedReason"],
  });
export type AccessTapInput = z.infer<typeof AccessTapInputSchema>;
