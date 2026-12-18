/** Stable M65 fixture IDs (D16, NEX-546). */
export const SPORT_TEAM = {
  rv: { football: "sptm-rv-football", athletics: "sptm-rv-athletics" },
  nb: { basketball: "sptm-nb-basketball", rowing: "sptm-nb-rowing" },
  hm: { badminton: "sptm-hm-badminton" },
} as const;

export const SPORT_FIXTURE = {
  rv: { relayHouse: "spfx-rv-relay-house", oakridge: "spfx-rv-oakridge" },
  nb: { westport: "spfx-nb-westport", harbour: "spfx-nb-harbour" },
  hm: { eastside: "spfx-hm-eastside", bayview: "spfx-hm-bayview" },
} as const;

export const MATCH_CONTRIBUTION = {
  rv: {
    relayPoints: "spmc-rv-relay-points",
    relayAward: "spmc-rv-relay-award",
    footballGoal: "spmc-rv-football-goal",
    footballAssist: "spmc-rv-football-assist",
  },
  nb: {
    basketballPoints: "spmc-nb-basketball-points",
    basketballAssist: "spmc-nb-basketball-assist",
  },
} as const;

export const TRAINING_SESSION = {
  rv: { football: "spts-rv-football" },
  nb: { basketball: "spts-nb-basketball" },
  hm: { badminton: "spts-hm-badminton" },
} as const;

export const TRAINING_ATTENDANCE = {
  rv: {
    oliver: "spta-rv-oliver",
    leoAbsent: "spta-rv-leo-absent",
    leoCorrection: "spta-rv-leo-correction",
  },
  nb: {
    jordan: "spta-nb-jordan",
    sofia: "spta-nb-sofia",
  },
  hm: {
    ethan: "spta-hm-ethan",
  },
} as const;

export const FITNESS_RECORD = {
  rv: { shuttleRun: "spfr-rv-shuttle-run" },
  nb: { sitAndReach: "spfr-nb-sit-and-reach" },
  hm: { shuttleLevel: "spfr-hm-shuttle-level" },
} as const;
