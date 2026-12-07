import type { FacilityBooking, MaintenanceTicket } from "@nexus/contracts";
import { STAFF_EMPLOYMENTS } from "./hr";
import { INSTITUTION, PERSON, TENANT } from "./ids";
import { ROOM } from "./ids-stage3";
import {
  FACILITY_BOOKING as FB,
  FACILITY_FILE as FF,
  MAINTENANCE_TICKET as TK,
  MAINTENANCE_TICKET_CLIENT as TKC,
} from "./ids-stage5-facilities";
import { STAFF_EMPLOYMENT as STAFF } from "./ids-stage5-people";
import { ASSET } from "./ids-stage5-stock";
import { ROOMS } from "./ops-timetable";
import { CREATED_AT, UPDATED_AT } from "./tenants";

const stamps = { createdAt: CREATED_AT, updatedAt: UPDATED_AT } as const;
const { littleSteps: LS, riverside: RV, northbridge: NB, apex: AX, harmony: HM } = TENANT;

const ORG = {
  [LS]: INSTITUTION.littleSteps,
  [RV]: INSTITUTION.riversideSchool,
  [NB]: INSTITUTION.northbridge,
  [AX]: INSTITUTION.apex,
  [HM]: INSTITUTION.harmony,
} as const;
type TenantId = keyof typeof ORG;

function staffId(employmentId: string): string {
  const row = STAFF_EMPLOYMENTS.find((emp) => emp.id === employmentId);
  if (!row) throw new Error(`Missing employment ${employmentId}`);
  return row.staffProfileId;
}

function roomTenant(roomId: string): TenantId {
  const room = ROOMS.find((candidate) => candidate.id === roomId);
  if (!room) throw new Error(`Missing room ${roomId}`);
  return room.tenantId as TenantId;
}

type BookingExtras = Partial<
  Pick<FacilityBooking, "attendees" | "decidedByStaffProfileId" | "decidedAt" | "rejectionNote">
>;

function booking(
  id: string,
  roomId: string,
  bookedByPersonId: string,
  purpose: string,
  window: readonly [startsAt: string, endsAt: string],
  status: FacilityBooking["status"],
  extras: BookingExtras = {},
): FacilityBooking {
  return {
    id,
    tenantId: roomTenant(roomId),
    roomId,
    bookedByPersonId,
    purpose,
    startsAt: window[0],
    endsAt: window[1],
    attendees: null,
    status,
    decidedByStaffProfileId: null,
    decidedAt: null,
    rejectionNote: null,
    ...extras,
    ...stamps,
  };
}

export const FACILITY_BOOKINGS: readonly FacilityBooking[] = [
  booking(
    FB.lsConfirmed,
    ROOM.ls[1],
    PERSON.lsArjun,
    "Parent orientation circle",
    ["2026-11-12T04:30:00Z", "2026-11-12T06:00:00Z"],
    "confirmed",
    {
      attendees: 16,
      decidedByStaffProfileId: staffId(STAFF.lsPriya),
      decidedAt: "2026-11-10T05:00:00Z",
    },
  ),
  booking(
    FB.rvConfirmedMorning,
    ROOM.rvSouth[1],
    PERSON.rvTom,
    "Year 10 science fair setup",
    ["2026-11-13T09:00:00Z", "2026-11-13T11:00:00Z"],
    "confirmed",
    {
      attendees: 35,
      decidedByStaffProfileId: staffId(STAFF.rvHelen),
      decidedAt: "2026-11-10T10:00:00Z",
    },
  ),
  booking(
    FB.rvConfirmedAfternoon,
    ROOM.rvSouth[1],
    PERSON.rvAmira,
    "Parent choir rehearsal",
    ["2026-11-13T13:00:00Z", "2026-11-13T15:00:00Z"],
    "confirmed",
    {
      attendees: 24,
      decidedByStaffProfileId: staffId(STAFF.rvHelen),
      decidedAt: "2026-11-10T11:00:00Z",
    },
  ),
  booking(
    FB.nbRequested,
    ROOM.nb[0],
    PERSON.nbJordan,
    "Robotics club demonstration",
    ["2026-11-16T18:00:00Z", "2026-11-16T20:00:00Z"],
    "requested",
    { attendees: 45 },
  ),
  booking(
    FB.nbRejected,
    ROOM.nb[1],
    PERSON.nbMarcus,
    "Weekend hardware build session",
    ["2026-11-14T14:00:00Z", "2026-11-14T17:00:00Z"],
    "rejected",
    {
      attendees: 28,
      decidedByStaffProfileId: staffId(STAFF.nbRobert),
      decidedAt: "2026-11-11T15:00:00Z",
      rejectionNote: "Lab is scheduled for network switch maintenance during that window.",
    },
  ),
  booking(
    FB.axCancelled,
    ROOM.ax[0],
    PERSON.axMeena,
    "Mock test review clinic",
    ["2026-11-15T06:00:00Z", "2026-11-15T08:00:00Z"],
    "cancelled",
  ),
  booking(
    FB.hmConfirmed,
    ROOM.hm[1],
    PERSON.hmDaniel,
    "Autumn piano showcase rehearsal",
    ["2026-11-19T08:00:00Z", "2026-11-19T10:30:00Z"],
    "confirmed",
    {
      attendees: 18,
      decidedByStaffProfileId: staffId(STAFF.hmWeiLing),
      decidedAt: "2026-11-12T06:00:00Z",
    },
  ),
];

type TicketDetails = Pick<
  MaintenanceTicket,
  "category" | "priority" | "status" | "description" | "reportedByPersonId" | "reportedAt"
> &
  Partial<
    Pick<
      MaintenanceTicket,
      | "roomId"
      | "assetId"
      | "locationText"
      | "photoFileIds"
      | "assignedToStaffProfileId"
      | "resolvedAt"
      | "resolutionNote"
    >
  >;

function ticket(
  key: keyof typeof TK,
  tenantId: TenantId,
  details: TicketDetails,
): MaintenanceTicket {
  return {
    id: TK[key],
    clientId: TKC[key],
    tenantId,
    institutionId: ORG[tenantId],
    roomId: null,
    assetId: null,
    locationText: null,
    photoFileIds: [],
    assignedToStaffProfileId: null,
    resolvedAt: null,
    resolutionNote: null,
    ...details,
    createdAt: details.reportedAt,
    updatedAt: details.resolvedAt ?? details.reportedAt,
  };
}

export const MAINTENANCE_TICKETS: readonly MaintenanceTicket[] = [
  ticket("lsCarpentry", LS, {
    roomId: ROOM.ls[0],
    assetId: ASSET.lsShelf,
    category: "carpentry",
    priority: "normal",
    status: "resolved",
    description: "Lower shelf bracket loosened on the classroom storage unit.",
    photoFileIds: [FF.lsShelfPhoto],
    reportedByPersonId: PERSON.lsArjun,
    reportedAt: "2026-11-08T05:00:00Z",
    assignedToStaffProfileId: staffId(STAFF.lsPriya),
    resolvedAt: "2026-11-08T09:30:00Z",
    resolutionNote: "Tightened bracket fasteners and checked shelf stability.",
  }),
  ticket("lsCleaning", LS, {
    roomId: ROOM.ls[1],
    category: "cleaning",
    priority: "low",
    status: "closed",
    description: "Floor mats near the garden door need deep sanitising after rain.",
    reportedByPersonId: PERSON.lsArjun,
    reportedAt: "2026-11-06T06:00:00Z",
    assignedToStaffProfileId: staffId(STAFF.lsPriya),
    resolvedAt: "2026-11-06T11:00:00Z",
    resolutionNote: "Mats washed, disinfected and dried before next session.",
  }),
  ticket("rvIt", RV, {
    roomId: ROOM.rvNorth[0],
    assetId: ASSET.rvProjector,
    category: "it",
    priority: "normal",
    status: "assigned",
    description: "Ceiling projector intermittently drops HDMI signal after ten minutes.",
    photoFileIds: [FF.rvProjectorPhoto],
    reportedByPersonId: PERSON.rvTom,
    reportedAt: "2026-11-10T08:30:00Z",
    assignedToStaffProfileId: staffId(STAFF.rvAmira),
  }),
  ticket("rvPlumbing", RV, {
    roomId: ROOM.rvNorth[1],
    locationText: "Lab sink bay 2",
    category: "plumbing",
    priority: "urgent",
    status: "in_progress",
    description: "Shutoff valve under science lab sink bay 2 is leaking steadily.",
    photoFileIds: [FF.rvSinkPhoto1, FF.rvSinkPhoto2],
    reportedByPersonId: PERSON.rvAmira,
    reportedAt: "2026-11-11T09:15:00Z",
    assignedToStaffProfileId: staffId(STAFF.rvHelen),
  }),
  ticket("nbElectrical", NB, {
    roomId: ROOM.nb[1],
    category: "electrical",
    priority: "high",
    status: "open",
    description: "Bench row C power strip tripped twice during morning lab startup.",
    reportedByPersonId: PERSON.nbElena,
    reportedAt: "2026-11-12T13:00:00Z",
  }),
  ticket("nbHvac", NB, {
    roomId: ROOM.nb[0],
    category: "hvac",
    priority: "normal",
    status: "on_hold",
    description: "Air handler vent rattles at high fan speed; waiting for damper part.",
    photoFileIds: [FF.nbHvacPhoto],
    reportedByPersonId: PERSON.nbMarcus,
    reportedAt: "2026-11-09T14:00:00Z",
    assignedToStaffProfileId: staffId(STAFF.nbRobert),
  }),
  ticket("axCivil", AX, {
    assetId: ASSET.axClassroom,
    locationText: "Teaching Annex walkway",
    category: "civil",
    priority: "high",
    status: "assigned",
    description: "Waterproofing strip along the modular classroom roof joint is lifting.",
    photoFileIds: [FF.axRoofPhoto],
    reportedByPersonId: PERSON.axMeena,
    reportedAt: "2026-11-10T04:30:00Z",
    assignedToStaffProfileId: staffId(STAFF.axKarthik),
  }),
  ticket("hmOther", HM, {
    locationText: "Main lobby noticeboard",
    category: "other",
    priority: "low",
    status: "open",
    description: "Acoustic panel latch beside the main lobby noticeboard does not close flush.",
    reportedByPersonId: PERSON.hmDaniel,
    reportedAt: "2026-11-12T03:00:00Z",
  }),
];
