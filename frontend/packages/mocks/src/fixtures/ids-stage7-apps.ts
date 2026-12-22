/** Stable M77 fixture IDs (D16). */
export const APP_PROFILE = {
  littleSteps: "map-ls",
  riverside: "map-rv",
  northbridge: "map-nb",
  apex: "map-ax",
  harmony: "map-hm",
} as const;

export const APP_KEY = {
  rvIos: "mak-rv-ios",
  rvAndroid: "mak-rv-android",
  rvAndroidOld: "mak-rv-android-old",
  lsAndroid: "mak-ls-android",
  hmAndroid: "mak-hm-android",
} as const;

export const APP_BUILD = {
  rvIos1: "mab-rv-ios-1",
  rvIos2: "mab-rv-ios-2",
  rvAndroid1: "mab-rv-android-1",
  rvAndroid2: "mab-rv-android-2",
  lsAndroid1: "mab-ls-android-1",
  lsAndroid2: "mab-ls-android-2",
  hmAndroid1: "mab-hm-android-1",
} as const;

export const APP_LISTING = {
  rvIosHi: "mal-rv-ios-hi",
  rvIosEn: "mal-rv-ios-en",
  rvAndroidEn: "mal-rv-android-en",
  lsAndroidEn: "mal-ls-android-en",
} as const;

export const APP_RELEASE = {
  rvIosInternal: "mar-rv-ios-internal",
  rvIosBeta: "mar-rv-ios-beta",
  rvIosProduction: "mar-rv-ios-production",
  rvAndroidInternal: "mar-rv-android-internal",
  rvAndroidBeta: "mar-rv-android-beta",
  lsAndroidProduction: "mar-ls-android-production",
} as const;
