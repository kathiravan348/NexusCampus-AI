import type { EmergencyAiDraft, EmergencyBroadcast, EmergencyEvent } from "@nexus/contracts";
import { CAMPUS, TENANT } from "./ids";
import {
  EMERGENCY_AI_DRAFT as D,
  EMERGENCY_BROADCAST as B,
  EMERGENCY_EVENT as EV,
} from "./ids-stage6-emergency";
import { GATE_STAFF as S } from "./visitors-gate";

/**
 * M85 emergency events, broadcasts and AI drafts (NEX-513, D192 rules 1 and 2). One drill per tenant, one real
 * weather event at Riverside, an active drill at Northbridge. Muster, reunification and crisis log: `-2`.
 */

const { littleSteps: LS, riverside: RV, northbridge: NB, apex: AX, harmony: HM } = TENANT;

type EventInput = Pick<
  EmergencyEvent,
  "id" | "tenantId" | "campusId" | "kind" | "mode" | "title" | "status" | "startedAt" | "endedAt"
> & { by: string };

function event({ by, ...input }: EventInput): EmergencyEvent {
  return {
    startedByStaffProfileId: by,
    createdAt: input.startedAt,
    updatedAt: input.endedAt ?? input.startedAt,
    ...input,
  };
}

export const EMERGENCY_EVENTS: readonly EmergencyEvent[] = [
  event({
    id: EV.lsFireDrill,
    tenantId: LS,
    campusId: CAMPUS.littleSteps,
    kind: "fire",
    mode: "drill",
    title: "Term fire drill",
    status: "ended",
    startedAt: "2026-11-12T04:30:00Z",
    endedAt: "2026-11-12T05:00:00Z",
    by: S.ls,
  }),
  event({
    id: EV.rvLockdownDrill,
    tenantId: RV,
    campusId: CAMPUS.riversideNorth,
    kind: "lockdown",
    mode: "drill",
    title: "North campus lockdown drill",
    status: "ended",
    startedAt: "2026-11-18T10:00:00Z",
    endedAt: "2026-11-18T10:40:00Z",
    by: S.rvLead,
  }),
  event({
    id: EV.rvStorm,
    tenantId: RV,
    campusId: null,
    kind: "weather",
    mode: "real",
    title: "Storm warning: early closure",
    status: "ended",
    startedAt: "2026-12-03T09:15:00Z",
    endedAt: "2026-12-03T13:30:00Z",
    by: S.rvLead,
  }),
  event({
    id: EV.nbEvacuationDrill,
    tenantId: NB,
    campusId: CAMPUS.northbridge,
    kind: "evacuation",
    mode: "drill",
    title: "Library evacuation drill",
    status: "ended",
    startedAt: "2026-11-25T15:00:00Z",
    endedAt: "2026-11-25T15:30:00Z",
    by: S.nb,
  }),
  event({
    id: EV.nbShelterDrillActive,
    tenantId: NB,
    campusId: CAMPUS.northbridge,
    kind: "shelter",
    mode: "drill",
    title: "Shelter-in-place drill",
    status: "active",
    startedAt: "2026-12-17T05:00:00Z",
    endedAt: null,
    by: S.nb,
  }),
  event({
    id: EV.axShelterDrill,
    tenantId: AX,
    campusId: CAMPUS.apex,
    kind: "shelter",
    mode: "drill",
    title: "Shelter drill (cyclone season)",
    status: "ended",
    startedAt: "2026-11-20T05:30:00Z",
    endedAt: "2026-11-20T06:00:00Z",
    by: S.ax,
  }),
  event({
    id: EV.hmFireDrill,
    tenantId: HM,
    campusId: CAMPUS.harmony,
    kind: "fire",
    mode: "drill",
    title: "Fire drill, all blocks",
    status: "ended",
    startedAt: "2026-12-02T02:00:00Z",
    endedAt: "2026-12-02T02:25:00Z",
    by: S.hm,
  }),
  event({
    id: EV.hmCancelledDrill,
    tenantId: HM,
    campusId: CAMPUS.harmony,
    kind: "evacuation",
    mode: "drill",
    title: "Evacuation drill (rain)",
    status: "cancelled",
    startedAt: "2026-12-10T03:00:00Z",
    endedAt: "2026-12-10T03:02:00Z",
    by: S.hm,
  }),
];

type BroadcastInput = Pick<
  EmergencyBroadcast,
  "id" | "tenantId" | "eventId" | "channels" | "audiences" | "message" | "sentAt" | "queued"
> &
  Partial<EmergencyBroadcast> & { by: string };

function broadcast({ by, ...input }: BroadcastInput): EmergencyBroadcast {
  return {
    aiDraftId: null,
    sentByStaffProfileId: by,
    delivered: input.queued,
    failed: 0,
    ...input,
  };
}

const DRILL_DONE = "The drill is over. Thank you, everyone. Classes continue as normal.";

export const EMERGENCY_BROADCASTS: readonly EmergencyBroadcast[] = [
  broadcast({
    id: B.lsFireDrill,
    tenantId: LS,
    eventId: EV.lsFireDrill,
    channels: ["push"],
    audiences: ["staff", "guardians"],
    message: "Fire drill this morning at the nursery. All children are safe. No action needed.",
    sentAt: "2026-11-12T05:02:00Z",
    queued: 14,
    by: S.ls,
  }),
  broadcast({
    id: B.rvLockdownDrill,
    tenantId: RV,
    eventId: EV.rvLockdownDrill,
    channels: ["push", "panel"],
    audiences: ["staff", "learners"],
    message: DRILL_DONE,
    sentAt: "2026-11-18T10:41:00Z",
    queued: 120,
    delivered: 118,
    failed: 2,
    by: S.rvLead,
  }),
  broadcast({
    id: B.rvStorm,
    tenantId: RV,
    eventId: EV.rvStorm,
    channels: ["push", "sms", "email"],
    audiences: ["staff", "guardians"],
    message:
      "Storm warning: school closes at 13:00 today. Please collect your child from the main hall. Buses run early.",
    aiDraftId: D.rvStormAccepted,
    sentAt: "2026-12-03T09:40:00Z",
    queued: 260,
    delivered: 251,
    failed: 6,
    by: S.rvLead,
  }),
  broadcast({
    id: B.nbEvacuationDrill,
    tenantId: NB,
    eventId: EV.nbEvacuationDrill,
    channels: ["push", "email"],
    audiences: ["staff", "learners", "visitors"],
    message: DRILL_DONE,
    sentAt: "2026-11-25T15:31:00Z",
    queued: 85,
    by: S.nb,
  }),
  broadcast({
    id: B.axShelterDrill,
    tenantId: AX,
    eventId: EV.axShelterDrill,
    channels: ["sms", "panel"],
    audiences: ["staff", "learners"],
    message: "தங்குமிடப் பயிற்சி முடிந்தது. வகுப்புகள் வழக்கம் போல் தொடரும்.",
    sentAt: "2026-11-20T06:01:00Z",
    queued: 64,
    delivered: 60,
    failed: 1,
    by: S.ax,
  }),
  broadcast({
    id: B.hmFireDrill,
    tenantId: HM,
    eventId: EV.hmFireDrill,
    channels: ["push"],
    audiences: ["staff"],
    message: DRILL_DONE,
    sentAt: "2026-12-02T02:26:00Z",
    queued: 40,
    by: S.hm,
  }),
];

type DraftInput = Pick<
  EmergencyAiDraft,
  "id" | "tenantId" | "eventId" | "kind" | "text" | "reasons" | "decision" | "createdAt"
> & { by: string | null; decidedAt: string | null };

function draft({ by, ...input }: DraftInput): EmergencyAiDraft {
  return { aiGenerated: true, decidedByStaffProfileId: by, ...input };
}

export const EMERGENCY_AI_DRAFTS: readonly EmergencyAiDraft[] = [
  draft({
    id: D.lsChecklist,
    tenantId: LS,
    eventId: null,
    kind: "drill_checklist",
    text: "1. Brief key workers.\n2. Check cot evacuation sheets.\n3. Sound alarm.\n4. Count at the assembly point.\n5. Record the time to clear.",
    reasons: ["Children under two need cot evacuation sheets", "Last drill took over four minutes"],
    decision: "accepted",
    createdAt: "2026-11-10T06:00:00Z",
    decidedAt: "2026-11-10T08:30:00Z",
    by: S.ls,
  }),
  draft({
    id: D.rvStormAccepted,
    tenantId: RV,
    eventId: EV.rvStorm,
    kind: "broadcast_message",
    text: "Storm warning: school closes at 13:00 today. Please collect your child from the main hall. Buses run early.",
    reasons: ["Weather service warning for this afternoon", "Guardians need the collection point"],
    decision: "accepted",
    createdAt: "2026-12-03T09:20:00Z",
    decidedAt: "2026-12-03T09:35:00Z",
    by: S.rvLead,
  }),
  draft({
    id: D.rvStormRejected,
    tenantId: RV,
    eventId: EV.rvStorm,
    kind: "broadcast_message",
    text: "School is closed today due to the storm.",
    reasons: ["Weather service warning for this afternoon"],
    decision: "rejected",
    createdAt: "2026-12-03T09:18:00Z",
    decidedAt: "2026-12-03T09:22:00Z",
    by: S.rvLead,
  }),
  draft({
    id: D.nbActiveEdited,
    tenantId: NB,
    eventId: EV.nbShelterDrillActive,
    kind: "broadcast_message",
    text: "Shelter-in-place drill in progress. Stay in your room until the all-clear.",
    reasons: ["Drill started on the main campus", "Visitors on site need the same instruction"],
    decision: "edited",
    createdAt: "2026-12-17T05:01:00Z",
    decidedAt: "2026-12-17T05:03:00Z",
    by: S.nb,
  }),
  draft({
    id: D.axPending,
    tenantId: AX,
    eventId: null,
    kind: "broadcast_message",
    text: "பயிற்சி அறிவிப்பு: நாளை காலை 11 மணிக்கு வெளியேற்றப் பயிற்சி நடைபெறும்.",
    reasons: ["Next drill is due this month"],
    decision: "pending",
    createdAt: "2026-12-15T04:00:00Z",
    decidedAt: null,
    by: null,
  }),
];
