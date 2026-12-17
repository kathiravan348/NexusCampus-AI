/** Stable M53 fixture IDs (D16, NEX-544). */
export const HOSTEL_BLOCK = {
  rv: { main: "m53hb-rv-main", annex: "m53hb-rv-annex" },
  nb: { main: "m53hb-nb-main", annex: "m53hb-nb-annex" },
} as const;

export const HOSTEL_ROOM = {
  rv: {
    mainGround: "m53hr-rv-main-ground",
    mainFirst: "m53hr-rv-main-first",
    mainSecond: "m53hr-rv-main-second",
    annexGround: "m53hr-rv-annex-ground",
    annexFirst: "m53hr-rv-annex-first",
    annexSecond: "m53hr-rv-annex-second",
  },
  nb: {
    mainGround: "m53hr-nb-main-ground",
    mainFirst: "m53hr-nb-main-first",
    mainSecond: "m53hr-nb-main-second",
    annexGround: "m53hr-nb-annex-ground",
    annexFirst: "m53hr-nb-annex-first",
    annexSecond: "m53hr-nb-annex-second",
  },
} as const;

export const BED_ALLOCATION = {
  rv: {
    first: "m53ba-rv-first",
    second: "m53ba-rv-second",
    third: "m53ba-rv-third",
    ended: "m53ba-rv-ended",
  },
  nb: { first: "m53ba-nb-first", second: "m53ba-nb-second", third: "m53ba-nb-third" },
} as const;

export const ROLL_CALL = {
  rv: { night: "m53rc-rv-night", other: "m53rc-rv-other" },
  nb: { morning: "m53rc-nb-morning" },
} as const;

export const ROLL_CALL_MARK = {
  rv: {
    absent: "m53rm-rv-absent",
    onLeave: "m53rm-rv-on-leave",
    correction: "m53rm-rv-correction",
    annexPresent: "m53rm-rv-annex-present",
  },
  nb: {
    onLeave: "m53rm-nb-on-leave",
    present: "m53rm-nb-present",
    sickBay: "m53rm-nb-sick-bay",
  },
} as const;

export const OUT_PASS = {
  rv: {
    approved: "m53op-rv-approved",
    returned: "m53op-rv-returned",
    requested: "m53op-rv-requested",
  },
  nb: { overdue: "m53op-nb-overdue", out: "m53op-nb-out", rejected: "m53op-nb-rejected" },
} as const;

export const MESS_SUBSCRIPTION = {
  rv: { first: "m53ms-rv-first", second: "m53ms-rv-second", third: "m53ms-rv-third" },
  nb: { first: "m53ms-nb-first", second: "m53ms-nb-second", third: "m53ms-nb-third" },
} as const;

export const ALLOCATION_SUGGESTION = {
  rv: { pending: "m53as-rv-pending", accepted: "m53as-rv-accepted" },
  nb: { edited: "m53as-nb-edited", rejected: "m53as-nb-rejected" },
} as const;
