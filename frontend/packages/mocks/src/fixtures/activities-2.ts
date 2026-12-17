import type { EventPlanDraft, EventRegistration, House, HousePoint } from "@nexus/contracts";
import { GUARDIAN_RELATIONSHIPS } from "./families";
import { PERSON, TENANT } from "./ids";
import { LEARNER } from "./ids-stage3";
import {
  CAMPUS_EVENT,
  EVENT_PLAN_DRAFT,
  EVENT_REGISTRATION,
  HOUSE,
  HOUSE_POINT,
} from "./ids-stage6-activities";
import { GATE_STAFF, learnerProfileOf } from "./visitors-gate";

const { littleSteps: LS, riverside: RV, northbridge: NB, apex: AX, harmony: HM } = TENANT;

const storyGuardian = GUARDIAN_RELATIONSHIPS.find(
  (row) => row.tenantId === LS && row.learnerPersonId === PERSON.lsKavya,
);
if (!storyGuardian) throw new Error("Missing guardian relationship for the story circle");

const freeTicket = { payment: "free", walletEntryId: null, providerReference: null } as const;
const noCheckIn = { checkedInAt: null, clientId: null } as const;

export const EVENT_REGISTRATIONS: readonly EventRegistration[] = [
  {
    id: EVENT_REGISTRATION.ls.guardian,
    tenantId: LS,
    eventId: CAMPUS_EVENT.ls.storyCircle,
    attendeeKind: "guardian",
    attendeeRefId: storyGuardian.guardianPersonId,
    guestName: null,
    status: "attended",
    ticketCount: 1,
    ...freeTicket,
    checkedInAt: "2026-12-12T04:35:00Z",
    clientId: null,
    createdAt: "2026-12-04T05:00:00Z",
    updatedAt: "2026-12-12T04:35:00Z",
  },
  {
    id: EVENT_REGISTRATION.rv.relay,
    tenantId: RV,
    eventId: CAMPUS_EVENT.rv.relayMeet,
    attendeeKind: "learner",
    attendeeRefId: learnerProfileOf(PERSON.rvOliver),
    guestName: null,
    status: "attended",
    ticketCount: 1,
    ...freeTicket,
    checkedInAt: "2026-12-11T13:05:00Z",
    clientId: "acde921f-3ec5-42fd-ba87-32afbe4d67af",
    createdAt: "2026-12-03T13:00:00Z",
    updatedAt: "2026-12-11T13:20:00Z",
  },
  {
    id: EVENT_REGISTRATION.rv.concert,
    tenantId: RV,
    eventId: CAMPUS_EVENT.rv.alumniConcert,
    attendeeKind: "learner",
    attendeeRefId: learnerProfileOf(PERSON.rvMia),
    guestName: null,
    status: "registered",
    ticketCount: 1,
    payment: "online",
    walletEntryId: null,
    providerReference: "evt_pay_rv_01",
    ...noCheckIn,
    createdAt: "2026-12-14T16:00:00Z",
    updatedAt: "2026-12-14T16:00:00Z",
  },
  {
    id: EVENT_REGISTRATION.nb.guest,
    tenantId: NB,
    eventId: CAMPUS_EVENT.nb.openDay,
    attendeeKind: "guest",
    attendeeRefId: null,
    guestName: "Robin Sample",
    status: "registered",
    ticketCount: 2,
    ...freeTicket,
    ...noCheckIn,
    createdAt: "2026-12-14T15:00:00Z",
    updatedAt: "2026-12-14T15:00:00Z",
  },
  {
    id: EVENT_REGISTRATION.nb.waitlist,
    tenantId: NB,
    eventId: CAMPUS_EVENT.nb.openDay,
    attendeeKind: "learner",
    attendeeRefId: learnerProfileOf(PERSON.nbJordan),
    guestName: null,
    status: "waitlisted",
    ticketCount: 1,
    ...freeTicket,
    ...noCheckIn,
    createdAt: "2026-12-15T15:00:00Z",
    updatedAt: "2026-12-15T15:00:00Z",
  },
  {
    id: EVENT_REGISTRATION.ax.learner,
    tenantId: AX,
    eventId: CAMPUS_EVENT.ax.examWorkshop,
    attendeeKind: "learner",
    attendeeRefId: learnerProfileOf(PERSON.axVijay),
    guestName: null,
    status: "cancelled",
    ticketCount: 1,
    payment: "online",
    walletEntryId: null,
    providerReference: "evt_pay_ax_01",
    ...noCheckIn,
    createdAt: "2026-12-14T09:00:00Z",
    updatedAt: "2026-12-16T09:00:00Z",
  },
  {
    id: EVENT_REGISTRATION.hm.staff,
    tenantId: HM,
    eventId: CAMPUS_EVENT.hm.rehearsal,
    attendeeKind: "staff",
    attendeeRefId: GATE_STAFF.hm,
    guestName: null,
    status: "no_show",
    ticketCount: 1,
    ...freeTicket,
    ...noCheckIn,
    createdAt: "2026-12-07T04:00:00Z",
    updatedAt: "2026-12-15T09:40:00Z",
  },
];

export const HOUSES: readonly House[] = [
  { id: HOUSE.ls.acorn, tenantId: LS, name: "Acorn", colour: "#9B4E26", active: true },
  { id: HOUSE.ls.fern, tenantId: LS, name: "Fern", colour: "#397046", active: true },
  { id: HOUSE.rv.cedar, tenantId: RV, name: "Cedar", colour: "#7F384B", active: true },
  { id: HOUSE.rv.willow, tenantId: RV, name: "Willow", colour: "#245C8A", active: true },
  { id: HOUSE.hm.tempo, tenantId: HM, name: "Tempo", colour: "#574392", active: true },
  { id: HOUSE.hm.chorus, tenantId: HM, name: "Chorus", colour: "#9A5718", active: false },
];

const relayAward = {
  tenantId: RV,
  houseId: HOUSE.rv.cedar,
  points: 10,
  reason: "Relay team participation",
  learnerId: LEARNER.rvOliver,
  eventId: CAMPUS_EVENT.rv.relayMeet,
  awardedByStaffProfileId: GATE_STAFF.rv,
};

export const HOUSE_POINTS: readonly HousePoint[] = [
  {
    id: HOUSE_POINT.ls.sharing,
    tenantId: LS,
    houseId: HOUSE.ls.acorn,
    points: 3,
    reason: "Shared materials during group activity",
    learnerId: LEARNER.lsKavya,
    eventId: null,
    awardedByStaffProfileId: GATE_STAFF.ls,
    at: "2026-12-10T06:00:00Z",
  },
  { ...relayAward, id: HOUSE_POINT.rv.relay, at: "2026-12-11T15:15:00Z" },
  { ...relayAward, id: HOUSE_POINT.rv.duplicate, at: "2026-12-11T15:16:00Z" },
  {
    ...relayAward,
    id: HOUSE_POINT.rv.correction,
    points: -relayAward.points,
    reason: "Correction: duplicate entry",
    at: "2026-12-11T15:30:00Z",
  },
  {
    id: HOUSE_POINT.hm.rehearsal,
    tenantId: HM,
    houseId: HOUSE.hm.tempo,
    points: 6,
    reason: "Group rehearsal participation",
    learnerId: null,
    eventId: CAMPUS_EVENT.hm.rehearsal,
    awardedByStaffProfileId: GATE_STAFF.hm,
    at: "2026-12-15T10:00:00Z",
  },
];

export const EVENT_PLAN_DRAFTS: readonly EventPlanDraft[] = [
  {
    id: EVENT_PLAN_DRAFT.rv.accepted,
    tenantId: RV,
    eventId: CAMPUS_EVENT.rv.alumniConcert,
    aiGenerated: true,
    sections: [
      {
        title: "Schedule",
        body: "Open the doors thirty minutes before the concert and allow a short interval.",
      },
    ],
    reasons: ["Past attendance totals support one seating in the hall."],
    decision: "accepted",
    decidedByStaffProfileId: GATE_STAFF.rvLead,
    decidedAt: "2026-12-12T11:30:00Z",
    createdAt: "2026-12-10T10:30:00Z",
  },
  {
    id: EVENT_PLAN_DRAFT.nb.pending,
    tenantId: NB,
    eventId: null,
    aiGenerated: true,
    sections: [
      { title: "Venue and capacity", body: "Reserve two studio slots with twelve seats each." },
    ],
    reasons: ["Past attendance totals suggest demand for two sessions."],
    decision: "pending",
    decidedByStaffProfileId: null,
    decidedAt: null,
    createdAt: "2026-12-16T15:00:00Z",
  },
  {
    id: EVENT_PLAN_DRAFT.ax.rejected,
    tenantId: AX,
    eventId: CAMPUS_EVENT.ax.examWorkshop,
    aiGenerated: true,
    sections: [
      { title: "Schedule", body: "Run two consecutive practice sessions in the seminar room." },
    ],
    reasons: ["Past attendance exceeded the room capacity for a single session."],
    decision: "rejected",
    decidedByStaffProfileId: GATE_STAFF.ax,
    decidedAt: "2026-12-16T08:45:00Z",
    createdAt: "2026-12-12T04:00:00Z",
  },
  {
    id: EVENT_PLAN_DRAFT.hm.edited,
    tenantId: HM,
    eventId: CAMPUS_EVENT.hm.recital,
    aiGenerated: true,
    sections: [
      { title: "Capacity", body: "Set out ninety seats and leave the aisles clear." },
      { title: "Venue schedule", body: "Reserve the hall thirty minutes before doors open." },
    ],
    reasons: ["Past attendance was within the hall capacity."],
    decision: "edited",
    decidedByStaffProfileId: GATE_STAFF.hm,
    decidedAt: "2026-12-16T07:00:00Z",
    createdAt: "2026-12-14T06:00:00Z",
  },
];
