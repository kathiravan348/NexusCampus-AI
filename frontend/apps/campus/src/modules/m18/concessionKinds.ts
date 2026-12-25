import type { ConcessionKind, ConcessionMode } from "@nexus/contracts";
import type { MessageKey } from "@nexus/i18n";

export const CONCESSION_KIND_KEY: Readonly<Record<ConcessionKind, MessageKey>> = {
  sibling: "m18.concessionKind.sibling",
  merit: "m18.concessionKind.merit",
  need_based: "m18.concessionKind.needBased",
  staff_child: "m18.concessionKind.staffChild",
  scholarship: "m18.concessionKind.scholarship",
  award_credit: "m18.concessionKind.awardCredit",
  other: "m18.concessionKind.other",
};

export const CONCESSION_MODE_KEY: Readonly<Record<ConcessionMode, MessageKey>> = {
  percent: "m18.concessionMode.percent",
  fixed: "m18.concessionMode.fixed",
};
