/** Stable M64 fixture IDs (D16, NEX-545). */
export const CAMPUS_EVENT = {
  ls: { storyCircle: "cevt-ls-story-circle", puppetShow: "cevt-ls-puppet-show" },
  rv: { relayMeet: "cevt-rv-relay-meet", alumniConcert: "cevt-rv-alumni-concert" },
  nb: { openDay: "cevt-nb-open-day", designForum: "cevt-nb-design-forum" },
  ax: { studyClinic: "cevt-ax-study-clinic", examWorkshop: "cevt-ax-exam-workshop" },
  hm: { rehearsal: "cevt-hm-rehearsal", recital: "cevt-hm-recital" },
} as const;

export const CLUB = {
  ls: { story: "aclb-ls-story" },
  rv: { athletics: "aclb-rv-athletics" },
  nb: { design: "aclb-nb-design" },
  ax: { puzzles: "aclb-ax-puzzles" },
  hm: { ensemble: "aclb-hm-ensemble" },
} as const;

export const CLUB_MEMBERSHIP = {
  ls: { story: "acmem-ls-story" },
  rv: { athletics: "acmem-rv-athletics" },
  nb: { design: "acmem-nb-design" },
  ax: { puzzles: "acmem-ax-puzzles" },
  hm: { ensemble: "acmem-hm-ensemble" },
} as const;

export const EVENT_REGISTRATION = {
  ls: { guardian: "evreg-ls-guardian" },
  rv: { relay: "evreg-rv-relay", concert: "evreg-rv-concert" },
  nb: { guest: "evreg-nb-guest", waitlist: "evreg-nb-waitlist" },
  ax: { learner: "evreg-ax-learner" },
  hm: { staff: "evreg-hm-staff" },
} as const;

export const HOUSE = {
  ls: { acorn: "ahse-ls-acorn", fern: "ahse-ls-fern" },
  rv: { cedar: "ahse-rv-cedar", willow: "ahse-rv-willow" },
  hm: { tempo: "ahse-hm-tempo", chorus: "ahse-hm-chorus" },
} as const;

export const HOUSE_POINT = {
  ls: { sharing: "ahpt-ls-sharing" },
  rv: { relay: "ahpt-rv-relay", duplicate: "ahpt-rv-duplicate", correction: "ahpt-rv-correction" },
  hm: { rehearsal: "ahpt-hm-rehearsal" },
} as const;

export const EVENT_PLAN_DRAFT = {
  rv: { accepted: "evplan-rv-accepted" },
  nb: { pending: "evplan-nb-pending" },
  ax: { rejected: "evplan-ax-rejected" },
  hm: { edited: "evplan-hm-edited" },
} as const;
