import type { RestockSuggestion, ShopOrder, ShopSale } from "@nexus/contracts";
import { GUARDIAN_RELATIONSHIPS } from "./families";
import { CAMPUS, PERSON, TENANT } from "./ids";
import { LEARNER } from "./ids-stage3";
import {
  RESTOCK_SUGGESTION as R,
  SHOP_ORDER as O,
  SHOP_SALE as S,
  SHOP_VARIANT as V,
} from "./ids-stage6-shop";
import { WALLET_ENTRY } from "./ids-stage6-wallet";
import { SHOP_VARIANTS } from "./shop";
import { GATE_STAFF } from "./visitors-gate";
import { WALLET_ENTRIES } from "./wallet";

const { littleSteps: LS, riverside: RV, northbridge: NB, apex: AX } = TENANT;

function variantFor(id: string) {
  const variant = SHOP_VARIANTS.find((row) => row.id === id);
  if (!variant) throw new Error(`Missing shop variant ${id}`);
  return variant;
}

function entryFor(id: string) {
  const entry = WALLET_ENTRIES.find((row) => row.id === id);
  if (!entry) throw new Error(`Missing wallet entry ${id}`);
  return entry;
}

type LearnerKey = keyof typeof LEARNER;

function guardianOf(tenantId: string, learner: LearnerKey): string {
  const link = GUARDIAN_RELATIONSHIPS.find(
    (row) => row.tenantId === tenantId && row.learnerPersonId === PERSON[learner],
  );
  if (!link) throw new Error(`Missing guardian for shop order in ${tenantId}`);
  return link.guardianPersonId;
}

type OrderDetails = Pick<
  ShopOrder,
  "id" | "campusId" | "payment" | "status" | "createdAt" | "updatedAt"
> &
  Partial<Pick<ShopOrder, "walletEntryId" | "providerReference" | "collectedAt">>;

function order(
  details: OrderDetails,
  learner: LearnerKey,
  variantId: string,
  quantity = 1,
): ShopOrder {
  const { tenantId, currency, price } = variantFor(variantId);
  return {
    walletEntryId: null,
    providerReference: null,
    collectedAt: null,
    ...details,
    tenantId,
    currency,
    learnerId: LEARNER[learner],
    placedByPersonId: guardianOf(tenantId, learner),
    lines: [{ variantId, quantity, unitPrice: price }],
    total: quantity * price,
  };
}

const walletPlacedAt = "2026-12-10T09:00:00Z";
const collectedAt = "2026-12-11T09:30:00Z";

export const SHOP_ORDERS: readonly ShopOrder[] = [
  order(
    {
      id: O.lsWallet,
      campusId: CAMPUS.littleSteps,
      payment: "wallet",
      status: "cancelled",
      createdAt: walletPlacedAt,
      updatedAt: entryFor(WALLET_ENTRY.lsStoreReversal).at,
    },
    "lsKavya",
    V.lsPoloSmall,
  ),
  order(
    {
      id: O.rvWallet,
      campusId: CAMPUS.riversideNorth,
      payment: "wallet",
      status: "collected",
      walletEntryId: WALLET_ENTRY.rvStore,
      collectedAt,
      createdAt: walletPlacedAt,
      updatedAt: collectedAt,
    },
    "rvOliver",
    V.rvPaperReam,
    2,
  ),
  order(
    {
      id: O.nbWallet,
      campusId: CAMPUS.northbridge,
      payment: "wallet",
      status: "paid",
      walletEntryId: WALLET_ENTRY.nbStore,
      createdAt: walletPlacedAt,
      updatedAt: entryFor(WALLET_ENTRY.nbStore).at,
    },
    "nbJordan",
    V.nbKitStarter,
  ),
  order(
    {
      id: O.axWallet,
      campusId: CAMPUS.apex,
      payment: "wallet",
      status: "ready",
      walletEntryId: WALLET_ENTRY.axStore,
      createdAt: walletPlacedAt,
      updatedAt: "2026-12-11T10:00:00Z",
    },
    "axVijay",
    V.axGuideFoundation,
  ),
  order(
    {
      id: O.hmWallet,
      campusId: CAMPUS.harmony,
      payment: "wallet",
      status: "ready",
      walletEntryId: WALLET_ENTRY.hmStore,
      createdAt: walletPlacedAt,
      updatedAt: "2026-12-11T09:00:00Z",
    },
    "hmEthan",
    V.hmBookBeginner,
  ),
  order(
    {
      id: O.lsOnline,
      campusId: CAMPUS.littleSteps,
      payment: "online",
      status: "paid",
      providerReference: "pay_demo_ls_0001",
      createdAt: "2026-12-15T08:00:00Z",
      updatedAt: "2026-12-15T08:03:00Z",
    },
    "lsRohan",
    V.lsPoloMedium,
  ),
  order(
    {
      id: O.rvCollection,
      campusId: CAMPUS.riversideNorth,
      payment: "cash_on_collection",
      status: "placed",
      createdAt: "2026-12-16T13:00:00Z",
      updatedAt: "2026-12-16T13:00:00Z",
    },
    "rvOliver",
    V.rvWorkbookBookOne,
  ),
];

const saleAt = "2026-12-12T09:00:00Z";

function cashSale(
  till: keyof Omit<typeof GATE_STAFF, "rvLead">,
  campusId: string,
  clientId: string,
  variantId: string,
  quantity: number,
): ShopSale {
  const { tenantId, currency, price } = variantFor(variantId);
  return {
    id: S[till],
    tenantId,
    campusId,
    kind: "sale",
    returnsSaleId: null,
    lines: [{ variantId, quantity, unitPrice: price }],
    total: quantity * price,
    currency,
    payment: "cash",
    walletEntryId: null,
    at: saleAt,
    clientId,
    deviceId: `dev-shop-${till}`,
    recordedByStaffProfileId: GATE_STAFF[till],
  };
}

const lsSale = cashSale(
  "ls",
  CAMPUS.littleSteps,
  "55ca0001-ed4a-4af1-8ab1-ac4a5b6c7d8e",
  V.lsBrushSingle,
  1,
);

export const SHOP_SALES: readonly ShopSale[] = [
  lsSale,
  cashSale("rv", CAMPUS.riversideNorth, "55ca0002-ed4a-4af1-8ab1-ac4a5b6c7d8e", V.rvPaperReam, 3),
  cashSale("nb", CAMPUS.northbridge, "55ca0003-ed4a-4af1-8ab1-ac4a5b6c7d8e", V.nbClayOneKg, 1),
  cashSale("ax", CAMPUS.apex, "55ca0004-ed4a-4af1-8ab1-ac4a5b6c7d8e", V.axPencilsBox, 2),
  cashSale("hm", CAMPUS.harmony, "55ca0005-ed4a-4af1-8ab1-ac4a5b6c7d8e", V.hmCableShort, 2),
  {
    ...lsSale,
    id: S.lsReturn,
    kind: "return",
    returnsSaleId: lsSale.id,
    lines: lsSale.lines.map((line) => ({ ...line, quantity: -line.quantity })),
    total: -lsSale.total,
    at: "2026-12-13T09:00:00Z",
    clientId: "55ca0006-ed4a-4af1-8ab1-ac4a5b6c7d8e",
  },
];

const restockBase = { aiGenerated: true, createdAt: "2026-12-14T08:00:00Z" } as const;
const decidedAt = "2026-12-15T09:00:00Z";

export const RESTOCK_SUGGESTIONS: readonly RestockSuggestion[] = [
  {
    id: R.rvPending,
    tenantId: RV,
    campusId: CAMPUS.riversideNorth,
    ...restockBase,
    lines: [{ variantId: V.rvPaperReam, suggestedQuantity: 20 }],
    reasons: [
      "Till sales and campus collections used five reams.",
      "Stock was below its reorder level after a transfer.",
    ],
    decision: "pending",
    decidedByStaffProfileId: null,
    decidedAt: null,
  },
  {
    id: R.axAccepted,
    tenantId: AX,
    campusId: CAMPUS.apex,
    ...restockBase,
    lines: [{ variantId: V.axPencilsBox, suggestedQuantity: 20 }],
    reasons: ["The till sold two boxes of pencils.", "Stock was already below its reorder level."],
    decision: "accepted",
    decidedByStaffProfileId: GATE_STAFF.ax,
    decidedAt,
  },
  {
    id: R.lsEdited,
    tenantId: LS,
    campusId: CAMPUS.littleSteps,
    ...restockBase,
    lines: [{ variantId: V.lsBrushSingle, suggestedQuantity: 4 }],
    reasons: [
      "A till return offset the brush sale.",
      "The previous stock receipt was sixteen brushes.",
    ],
    decision: "edited",
    decidedByStaffProfileId: GATE_STAFF.ls,
    decidedAt,
  },
  {
    id: R.nbRejected,
    tenantId: NB,
    campusId: CAMPUS.northbridge,
    ...restockBase,
    lines: [{ variantId: V.nbClayOneKg, suggestedQuantity: 10 }],
    reasons: [
      "The till sold one kilogram of clay.",
      "The previous stock receipt was twenty-five kilograms.",
    ],
    decision: "rejected",
    decidedByStaffProfileId: GATE_STAFF.nb,
    decidedAt,
  },
];
