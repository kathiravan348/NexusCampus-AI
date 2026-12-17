import type { CampusCard, Wallet, WalletEntry } from "@nexus/contracts";
import { PERSON as P, TENANT } from "./ids";
import {
  CAMPUS_CARD,
  WALLET,
  WALLET_ENTRY as E,
  WALLET_SOURCE_REF as REF,
} from "./ids-stage6-wallet";
import { INSTITUTIONS } from "./tenants";
import { GATE_STAFF as S, learnerProfileOf } from "./visitors-gate";

/** M56 cards and ledger (NEX-540). Amounts use the tenant currency's minor units. */
const { littleSteps: LS, riverside: RV, northbridge: NB, apex: AX, harmony: HM } = TENANT;

const issuedOn = "2026-09-01";
const createdAt = `${issuedOn}T08:00:00Z`;
const snapshotAt = "2026-12-15T08:00:00Z";

type HolderKey = keyof typeof CAMPUS_CARD;

function card(
  holder: HolderKey,
  tenantId: string,
  holderKind: CampusCard["holderKind"],
  holderRefId: string,
  cardNumberLast4: string,
  details: Partial<Pick<CampusCard, "form" | "status" | "expiresOn" | "updatedAt">> = {},
): CampusCard {
  return {
    id: CAMPUS_CARD[holder],
    tenantId,
    holderKind,
    holderRefId,
    cardNumberLast4,
    form: "physical",
    status: "active",
    issuedOn,
    expiresOn: null,
    createdAt,
    updatedAt: createdAt,
    ...details,
  };
}

const cards: Record<HolderKey, CampusCard> = {
  lsKavya: card("lsKavya", LS, "learner", learnerProfileOf(P.lsKavya), "1101"),
  lsRohan: card("lsRohan", LS, "learner", learnerProfileOf(P.lsRohan), "1102", {
    status: "lost",
    updatedAt: "2026-12-12T05:00:00Z",
  }),
  lsArjun: card("lsArjun", LS, "staff", S.ls, "1103"),
  rvOliver: card("rvOliver", RV, "learner", learnerProfileOf(P.rvOliver), "1201"),
  rvMia: card("rvMia", RV, "learner", learnerProfileOf(P.rvMia), "1202", {
    status: "blocked",
    updatedAt: "2026-12-12T10:00:00Z",
  }),
  rvTom: card("rvTom", RV, "staff", S.rv, "1203"),
  rvHelen: card("rvHelen", RV, "staff", S.rvLead, "1204", { form: "virtual" }),
  nbJordan: card("nbJordan", NB, "learner", learnerProfileOf(P.nbJordan), "1301", {
    form: "virtual",
  }),
  nbSofia: card("nbSofia", NB, "learner", learnerProfileOf(P.nbSofia), "1302", {
    status: "expired",
    expiresOn: "2026-12-11",
    updatedAt: "2026-12-11T08:00:00Z",
  }),
  nbRobert: card("nbRobert", NB, "staff", S.nb, "1303"),
  axVijay: card("axVijay", AX, "learner", learnerProfileOf(P.axVijay), "1401"),
  axDivya: card("axDivya", AX, "learner", learnerProfileOf(P.axDivya), "1402"),
  axKarthik: card("axKarthik", AX, "staff", S.ax, "1403"),
  hmEthan: card("hmEthan", HM, "learner", learnerProfileOf(P.hmEthan), "1501"),
  hmChloe: card("hmChloe", HM, "learner", learnerProfileOf(P.hmChloe), "1502", {
    form: "virtual",
  }),
  hmWeiLing: card("hmWeiLing", HM, "staff", S.hm, "1503"),
};

export const CAMPUS_CARDS: readonly CampusCard[] = Object.values(cards);

type EntryInput = Omit<WalletEntry, "tenantId" | "walletId" | "currency" | "balanceAfter">;
type EntryDetails = Partial<
  Pick<EntryInput, "sourceModule" | "sourceRefId" | "reversesEntryId" | "clientId" | "deviceId">
>;

function entry(
  id: string,
  kind: WalletEntry["kind"],
  amount: number,
  at: string,
  recordedByStaffProfileId: string | null,
  details: EntryDetails = {},
): EntryInput {
  return {
    id,
    kind,
    amount,
    at,
    recordedByStaffProfileId,
    sourceModule: null,
    sourceRefId: null,
    reversesEntryId: null,
    clientId: null,
    deviceId: null,
    ...details,
  };
}

const creditAt = "2026-12-08T08:00:00Z";
const canteenAt = "2026-12-09T12:00:00Z";
const storeAt = "2026-12-10T12:00:00Z";
const correctionAt = "2026-12-11T12:00:00Z";

function credit(id: string, amount: number, by: string | null): EntryInput {
  return entry(id, "top_up", amount, creditAt, by);
}

const transfer = { sourceModule: "M56", sourceRefId: "wt-rv-staff" } as const;

// Entries are in posting order. Both sides of a transfer share a source reference.
const ledger: Record<HolderKey, readonly EntryInput[]> = {
  lsKavya: [
    credit(E.lsKavyaCredit, 50_000, null),
    entry(E.lsCanteen, "purchase", -6_000, canteenAt, S.ls, {
      sourceModule: "M54",
      sourceRefId: REF.lsCanteen,
      clientId: "56ab0001-ed4a-4af1-8ab1-6c4a5b6c7d8e",
      deviceId: "dev-pos-ls",
    }),
    entry(E.lsStore, "purchase", -12_500, storeAt, S.ls, {
      sourceModule: "M55",
      sourceRefId: REF.lsStore,
    }),
    entry(E.lsStoreReversal, "reversal", 12_500, correctionAt, S.ls, {
      reversesEntryId: E.lsStore,
    }),
  ],
  lsRohan: [credit(E.lsRohanCredit, 9_000, S.ls)],
  lsArjun: [credit(E.lsArjunCredit, 25_000, S.ls)],
  rvOliver: [
    credit(E.rvOliverCredit, 5_000, S.rv),
    entry(E.rvCanteen, "purchase", -450, canteenAt, S.rv, {
      sourceModule: "M54",
      sourceRefId: REF.rvCanteen,
      clientId: "56ab0002-ed4a-4af1-8ab1-6c4a5b6c7d8e",
      deviceId: "dev-pos-rv",
    }),
    entry(E.rvStore, "purchase", -1_100, storeAt, S.rv, {
      sourceModule: "M55",
      sourceRefId: REF.rvStore,
    }),
  ],
  rvMia: [
    credit(E.rvMiaCredit, 2_000, null),
    entry(E.rvMiaReversal, "reversal", -2_000, correctionAt, S.rv, {
      reversesEntryId: E.rvMiaCredit,
    }),
  ],
  rvTom: [
    credit(E.rvTomCredit, 10_000, S.rvLead),
    entry(E.rvTransferOut, "transfer_out", -1_500, correctionAt, S.rvLead, transfer),
  ],
  rvHelen: [
    credit(E.rvHelenCredit, 4_000, S.rv),
    entry(E.rvTransferIn, "transfer_in", 1_500, correctionAt, S.rvLead, transfer),
  ],
  nbJordan: [
    credit(E.nbJordanCredit, 7_500, S.nb),
    entry(E.nbCanteen, "purchase", -650, canteenAt, S.nb, {
      sourceModule: "M54",
      sourceRefId: REF.nbCanteen,
    }),
    entry(E.nbStore, "purchase", -1_400, storeAt, S.nb, {
      sourceModule: "M55",
      sourceRefId: REF.nbStore,
    }),
    entry(E.nbCanteenRefund, "refund", 250, correctionAt, S.nb, {
      sourceModule: "M54",
      sourceRefId: REF.nbCanteen,
    }),
  ],
  nbSofia: [credit(E.nbSofiaCredit, 1_500, S.nb)],
  nbRobert: [credit(E.nbRobertCredit, 4_000, S.nb)],
  axVijay: [
    credit(E.axVijayCredit, 60_000, S.ax),
    entry(E.axCanteen, "purchase", -8_500, canteenAt, S.ax, {
      sourceModule: "M54",
      sourceRefId: REF.axCanteen,
    }),
    entry(E.axStore, "purchase", -18_000, storeAt, S.ax, {
      sourceModule: "M55",
      sourceRefId: REF.axStore,
    }),
  ],
  axDivya: [credit(E.axDivyaCredit, 20_000, S.ax)],
  axKarthik: [entry(E.axKarthikCredit, "adjustment", 25_000, creditAt, S.ax)],
  hmEthan: [
    credit(E.hmEthanCredit, 6_000, S.hm),
    entry(E.hmCanteen, "purchase", -750, canteenAt, S.hm, {
      sourceModule: "M54",
      sourceRefId: REF.hmCanteen,
    }),
    entry(E.hmStore, "purchase", -1_800, storeAt, S.hm, {
      sourceModule: "M55",
      sourceRefId: REF.hmStore,
    }),
  ],
  hmChloe: [credit(E.hmChloeCredit, 2_000, S.hm)],
  hmWeiLing: [credit(E.hmWeiLingCredit, 5_000, S.hm)],
};

const walletStatus: Partial<Record<HolderKey, Wallet["status"]>> = {
  lsRohan: "frozen",
  rvMia: "closed",
};
const alerts: Partial<Record<HolderKey, number>> = {
  lsKavya: 10_000,
  nbSofia: 2_000,
  hmEthan: 1_500,
};

const walletLedgers = (Object.keys(WALLET) as HolderKey[]).map((holder) => {
  const { tenantId, holderKind, holderRefId } = cards[holder];
  const currency = INSTITUTIONS.find((row) => row.tenantId === tenantId)?.locale.currency;
  if (!currency) throw new Error(`Missing institution currency for ${tenantId}`);

  const id = WALLET[holder];
  let balance = 0;
  const entries: WalletEntry[] = ledger[holder].map((input) => {
    balance += input.amount;
    return { ...input, tenantId, walletId: id, currency, balanceAfter: balance };
  });
  const wallet: Wallet = {
    id,
    tenantId,
    holderKind,
    holderRefId,
    currency,
    balance,
    status: walletStatus[holder] ?? "active",
    lowBalanceAlert: alerts[holder] ?? null,
    updatedAt: snapshotAt,
  };
  return { wallet, entries };
});

export const WALLETS: readonly Wallet[] = walletLedgers.map(({ wallet }) => wallet);
export const WALLET_ENTRIES: readonly WalletEntry[] = walletLedgers.flatMap((row) => row.entries);
