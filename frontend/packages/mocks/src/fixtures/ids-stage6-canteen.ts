import { WALLET_SOURCE_REF } from "./ids-stage6-wallet";

/** Stable M54 fixture IDs (D16, NEX-541). */
export const MENU_ITEM = {
  lsEggRice: "mi-ls-egg-rice",
  lsApple: "mi-ls-apple",
  lsMilk: "mi-ls-milk",
  lsCustard: "mi-ls-custard",
  rvJacketPotato: "mi-rv-jacket-potato",
  rvPeanutBar: "mi-rv-peanut-bar",
  rvFruitCup: "mi-rv-fruit-cup",
  rvCocoa: "mi-rv-cocoa",
  nbBeanWrap: "mi-nb-bean-wrap",
  nbCarrots: "mi-nb-carrots",
  nbLemonade: "mi-nb-lemonade",
  nbCookie: "mi-nb-cookie",
  axChickpeaRice: "mi-ax-chickpea-rice",
  axCucumber: "mi-ax-cucumber",
  axPoha: "mi-ax-poha",
  axLassi: "mi-ax-lassi",
  hmNoodleBowl: "mi-hm-noodle-bowl",
  hmEdamame: "mi-hm-edamame",
  hmSoyMilk: "mi-hm-soy-milk",
  hmMangoPudding: "mi-hm-mango-pudding",
} as const;

export const DAILY_MENU = {
  lsPastLunch: "dm-ls-past-lunch",
  lsLunch: "dm-ls-lunch",
  lsSnack: "dm-ls-snack",
  rvLunch: "dm-rv-lunch",
  rvSnack: "dm-rv-snack",
  nbLunch: "dm-nb-lunch",
  nbBreakfast: "dm-nb-breakfast",
  axLunch: "dm-ax-lunch",
  axBreakfast: "dm-ax-breakfast",
  hmLunch: "dm-hm-lunch",
  hmDinner: "dm-hm-dinner",
} as const;

export const MEAL_PLAN = {
  lsKavya: "mp-ls-kavya",
  rvOliver: "mp-rv-oliver",
  nbJordan: "mp-nb-jordan",
  axVijay: "mp-ax-vijay",
  hmEthan: "mp-hm-ethan",
} as const;

export const PRE_ORDER = {
  lsCollected: "po-ls-collected",
  rvRefused: "po-rv-refused",
  nbPlaced: "po-nb-placed",
  axCancelled: "po-ax-cancelled",
} as const;

export const POS_SALE = {
  lsWallet: WALLET_SOURCE_REF.lsCanteen,
  rvWallet: WALLET_SOURCE_REF.rvCanteen,
  nbWallet: WALLET_SOURCE_REF.nbCanteen,
  axWallet: WALLET_SOURCE_REF.axCanteen,
  hmWallet: WALLET_SOURCE_REF.hmCanteen,
  nbCash: "ps-nb-cash",
  hmMealPlan: "ps-hm-meal-plan",
} as const;

export const DEMAND_FORECAST = {
  lsPending: "df-ls-pending",
  rvAccepted: "df-rv-accepted",
  nbEdited: "df-nb-edited",
  axRejected: "df-ax-rejected",
} as const;
