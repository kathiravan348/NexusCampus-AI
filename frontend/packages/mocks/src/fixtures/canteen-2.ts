import type { DemandForecast, PosSale, PreOrder } from "@nexus/contracts";
import { DAILY_MENUS, MENU_ITEMS } from "./canteen";
import { GUARDIAN_RELATIONSHIPS } from "./families";
import { PERSON, TENANT } from "./ids";
import { LEARNER } from "./ids-stage3";
import {
  DAILY_MENU as D,
  DEMAND_FORECAST as F,
  MENU_ITEM as M,
  POS_SALE as S,
  PRE_ORDER as O,
} from "./ids-stage6-canteen";
import { GATE_STAFF, learnerProfileOf } from "./visitors-gate";
import { WALLET_ENTRIES, WALLETS } from "./wallet";

const { littleSteps: LS, riverside: RV, northbridge: NB, apex: AX, harmony: HM } = TENANT;

function menuFor(id: string) {
  const menu = DAILY_MENUS.find((row) => row.id === id);
  if (!menu) throw new Error(`Missing canteen menu ${id}`);
  return menu;
}

function itemFor(id: string) {
  const item = MENU_ITEMS.find((row) => row.id === id);
  if (!item) throw new Error(`Missing canteen item ${id}`);
  return item;
}

function guardianOf(tenantId: string, learnerPersonId: string): string {
  const link = GUARDIAN_RELATIONSHIPS.find(
    (row) => row.tenantId === tenantId && row.learnerPersonId === learnerPersonId,
  );
  if (!link) throw new Error(`Missing guardian for canteen pre-order in ${tenantId}`);
  return link.guardianPersonId;
}

export const PRE_ORDERS: readonly PreOrder[] = [
  {
    id: O.lsCollected,
    tenantId: LS,
    learnerId: LEARNER.lsKavya,
    dailyMenuId: D.lsPastLunch,
    itemIds: [M.lsApple],
    status: "collected",
    placedByPersonId: guardianOf(LS, PERSON.lsKavya),
    createdAt: "2026-12-08T08:00:00Z",
    updatedAt: "2026-12-09T12:00:00Z",
  },
  {
    id: O.rvRefused,
    tenantId: RV,
    learnerId: LEARNER.rvLeo,
    dailyMenuId: D.rvSnack,
    itemIds: [M.rvPeanutBar],
    status: "refused_allergy",
    placedByPersonId: guardianOf(RV, PERSON.rvLeo),
    createdAt: "2026-12-17T09:00:00Z",
    updatedAt: "2026-12-17T09:00:00Z",
  },
  {
    id: O.nbPlaced,
    tenantId: NB,
    learnerId: LEARNER.nbJordan,
    dailyMenuId: D.nbLunch,
    itemIds: [M.nbBeanWrap],
    status: "placed",
    placedByPersonId: PERSON.nbJordan,
    createdAt: "2026-12-17T09:00:00Z",
    updatedAt: "2026-12-17T09:00:00Z",
  },
  {
    id: O.axCancelled,
    tenantId: AX,
    learnerId: LEARNER.axVijay,
    dailyMenuId: D.axLunch,
    itemIds: [M.axChickpeaRice, M.axCucumber],
    status: "cancelled",
    placedByPersonId: PERSON.axVijay,
    createdAt: "2026-12-17T09:00:00Z",
    updatedAt: "2026-12-17T10:00:00Z",
  },
];

const tillDevices: Readonly<Record<string, string>> = {
  [LS]: "dev-pos-ls",
  [RV]: "dev-pos-rv",
  [NB]: "dev-pos-nb",
  [AX]: "dev-pos-ax",
  [HM]: "dev-pos-hm",
};

function tillFor(tenantId: string): string {
  const deviceId = tillDevices[tenantId];
  if (!deviceId) throw new Error(`Missing canteen till for ${tenantId}`);
  return deviceId;
}

const deskClientIds: Readonly<Partial<Record<string, string>>> = {
  [S.nbWallet]: "54cb0001-ed4a-4af1-8ab1-6c4a5b6c7d8e",
  [S.axWallet]: "54cb0002-ed4a-4af1-8ab1-6c4a5b6c7d8e",
  [S.hmWallet]: "54cb0003-ed4a-4af1-8ab1-6c4a5b6c7d8e",
};

function walletSale(
  id: string,
  menuId: string,
  itemId: string,
  allergyOverride: PosSale["allergyOverride"] = null,
): PosSale {
  const entry = WALLET_ENTRIES.find(
    (row) => row.kind === "purchase" && row.sourceModule === "M54" && row.sourceRefId === id,
  );
  const wallet = WALLETS.find((row) => row.id === entry?.walletId);
  const clientId = entry?.clientId ?? deskClientIds[id];
  if (!entry?.recordedByStaffProfileId || !wallet || !clientId) {
    throw new Error(`Incomplete wallet purchase for canteen sale ${id}`);
  }

  return {
    id,
    tenantId: entry.tenantId,
    campusId: menuFor(menuId).campusId,
    buyerKind: wallet.holderKind,
    buyerRefId: wallet.holderRefId,
    lines: [{ itemId, quantity: 1, unitPrice: itemFor(itemId).price }],
    total: -entry.amount,
    currency: entry.currency,
    payment: "wallet",
    walletEntryId: entry.id,
    allergyOverride,
    at: entry.at,
    clientId,
    deviceId: entry.deviceId ?? tillFor(entry.tenantId),
    recordedByStaffProfileId: entry.recordedByStaffProfileId,
  };
}

export const POS_SALES: readonly PosSale[] = [
  walletSale(S.lsWallet, D.lsPastLunch, M.lsEggRice, {
    reason: "Parent confirmed by phone",
    byStaffProfileId: GATE_STAFF.ls,
  }),
  walletSale(S.rvWallet, D.rvLunch, M.rvJacketPotato),
  walletSale(S.nbWallet, D.nbLunch, M.nbBeanWrap),
  walletSale(S.axWallet, D.axLunch, M.axChickpeaRice),
  walletSale(S.hmWallet, D.hmLunch, M.hmNoodleBowl),
  {
    id: S.nbCash,
    tenantId: NB,
    campusId: menuFor(D.nbBreakfast).campusId,
    buyerKind: "guest",
    buyerRefId: null,
    lines: [{ itemId: M.nbLemonade, quantity: 2, unitPrice: 225 }],
    total: 450,
    currency: itemFor(M.nbLemonade).currency,
    payment: "cash",
    walletEntryId: null,
    allergyOverride: null,
    at: "2026-12-15T15:00:00Z",
    clientId: "54cb0004-ed4a-4af1-8ab1-6c4a5b6c7d8e",
    deviceId: tillFor(NB),
    recordedByStaffProfileId: GATE_STAFF.nb,
  },
  {
    id: S.hmMealPlan,
    tenantId: HM,
    campusId: menuFor(D.hmLunch).campusId,
    buyerKind: "learner",
    buyerRefId: learnerProfileOf(PERSON.hmEthan),
    lines: [{ itemId: M.hmNoodleBowl, quantity: 1, unitPrice: 750 }],
    total: 750,
    currency: itemFor(M.hmNoodleBowl).currency,
    payment: "meal_plan",
    walletEntryId: null,
    allergyOverride: null,
    at: "2026-12-15T04:00:00Z",
    clientId: "54cb0005-ed4a-4af1-8ab1-6c4a5b6c7d8e",
    deviceId: tillFor(HM),
    recordedByStaffProfileId: GATE_STAFF.hm,
  },
];

export const DEMAND_FORECASTS: readonly DemandForecast[] = [
  {
    id: F.lsPending,
    tenantId: LS,
    dailyMenuId: D.lsLunch,
    aiGenerated: true,
    lines: [
      { itemId: M.lsEggRice, expectedPortions: 32 },
      { itemId: M.lsApple, expectedPortions: 28 },
    ],
    expectedWastePortions: 3,
    reasons: ["Recent lunch menus show steady demand for rice dishes."],
    decision: "pending",
    decidedByStaffProfileId: null,
    decidedAt: null,
    createdAt: "2026-12-17T09:00:00Z",
  },
  {
    id: F.rvAccepted,
    tenantId: RV,
    dailyMenuId: D.rvLunch,
    aiGenerated: true,
    lines: [{ itemId: M.rvJacketPotato, expectedPortions: 58 }],
    expectedWastePortions: 4,
    reasons: ["Attendance totals have been steady over the last four comparable lunch days."],
    decision: "accepted",
    decidedByStaffProfileId: GATE_STAFF.rv,
    decidedAt: "2026-12-17T10:00:00Z",
    createdAt: "2026-12-17T09:00:00Z",
  },
  {
    id: F.nbEdited,
    tenantId: NB,
    dailyMenuId: D.nbLunch,
    aiGenerated: true,
    lines: [{ itemId: M.nbBeanWrap, expectedPortions: 90 }],
    expectedWastePortions: 8,
    reasons: ["Similar wrap menus used fewer portions in the last two lunch services."],
    decision: "edited",
    decidedByStaffProfileId: GATE_STAFF.nb,
    decidedAt: "2026-12-17T10:15:00Z",
    createdAt: "2026-12-17T09:00:00Z",
  },
  {
    id: F.axRejected,
    tenantId: AX,
    dailyMenuId: D.axBreakfast,
    aiGenerated: true,
    lines: [{ itemId: M.axPoha, expectedPortions: 36 }],
    expectedWastePortions: 6,
    reasons: ["Recent attendance totals were lower on comparable breakfast days."],
    decision: "rejected",
    decidedByStaffProfileId: GATE_STAFF.ax,
    decidedAt: "2026-12-17T10:30:00Z",
    createdAt: "2026-12-17T09:00:00Z",
  },
];
