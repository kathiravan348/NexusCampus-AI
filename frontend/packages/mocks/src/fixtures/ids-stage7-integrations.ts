/** Stable M75 fixture IDs (D16). */
export const HUB_API_CLIENT = {
  rvActive: "hac-rv-active",
  rvSuspended: "hac-rv-suspended",
  rvRevoked: "hac-rv-revoked",
  ls: "hac-ls-active",
  nb: "hac-nb-active",
} as const;

export const HUB_WEBHOOK = {
  rvActive: "hwh-rv-active",
  rvDisabled: "hwh-rv-disabled",
  ls: "hwh-ls-paused",
} as const;

export const HUB_DELIVERY = {
  delivered: "hwd-rv-delivered",
  failed: "hwd-rv-failed",
  pending: "hwd-rv-pending",
  abandoned: "hwd-rv-abandoned",
} as const;

export const HUB_EVENT = {
  delivered: "hev-rv-delivered",
  failed: "hev-rv-failed",
  pending: "hev-rv-pending",
  abandoned: "hev-rv-abandoned",
} as const;

export const HUB_CONNECTION = {
  rvRoster: "hcn-rv-roster",
  rvLti: "hcn-rv-lti",
  ls: "hcn-ls-workspace",
  nb: "hcn-nb-payment",
} as const;

export const HUB_SYNC_JOB = {
  succeeded: "hsj-rv-succeeded",
  failed: "hsj-rv-failed",
  running: "hsj-rv-running",
  queued: "hsj-rv-queued",
} as const;

export const HUB_MAPPING = {
  firstName: "hfm-rv-first-name",
  lastName: "hfm-rv-last-name",
  personId: "hfm-rv-person-id",
  classId: "hfm-rv-class-id",
  classTitle: "hfm-rv-class-title",
  enrolmentRole: "hfm-rv-enrolment-role",
} as const;

export const HUB_SUGGESTION = {
  pending: "hms-rv-pending",
  accepted: "hms-rv-accepted",
  dismissed: "hms-rv-dismissed",
} as const;
