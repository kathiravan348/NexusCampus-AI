import type { ServiceCatalogueItem, ServiceRequest } from "@nexus/contracts";
import { INSTITUTION as I, PERSON as PER, TENANT } from "./ids";
import {
  SERVICE_CATALOGUE_ITEM as CAT,
  SERVICE_FILE as FILE,
  SERVICE_REQUEST as REQ,
} from "./ids-stage5-service";
import { ROLE_PROFILES } from "./role-profiles";
import { CREATED_AT, UPDATED_AT } from "./tenants";

const stamps = { createdAt: CREATED_AT, updatedAt: UPDATED_AT } as const;
const { littleSteps: LS, riverside: RV, northbridge: NB, apex: AX, harmony: HM } = TENANT;

type Category = ServiceCatalogueItem["category"];
type Audience = ServiceCatalogueItem["audience"][number];
type Kind = ServiceRequest["kind"];
type Priority = ServiceRequest["priority"];
type Status = ServiceRequest["status"];

function staffId(tenantId: string, personId: string): string {
  const row = ROLE_PROFILES.find(
    (p) => p.tenantId === tenantId && p.personId === personId && p.kind === "staff",
  );
  if (!row) throw new Error(`Missing staff role profile for ${personId}`);
  return row.id;
}

const lsPriya = staffId(LS, PER.lsPriya);
const rvHelen = staffId(RV, PER.rvHelen);
const rvAmira = staffId(RV, PER.rvAmira);
const nbRobert = staffId(NB, PER.nbRobert);
const nbElena = staffId(NB, PER.nbElena);
const axMeena = staffId(AX, PER.axMeena);
const hmWeiLing = staffId(HM, PER.hmWeiLing);
const hmDaniel = staffId(HM, PER.hmDaniel);

const item = (
  id: string,
  at: readonly [string, string | null, string, string],
  spec: readonly [Category, readonly Audience[], string, number, number],
  active = true,
): ServiceCatalogueItem => ({
  id,
  tenantId: at[0],
  institutionId: at[1],
  code: at[2],
  name: at[3],
  category: spec[0],
  audience: [...spec[1]],
  ownerRoleCode: spec[2],
  slaFirstResponseHours: spec[3],
  slaResolveHours: spec[4],
  active,
  ...stamps,
});

/** M63 service catalogue across all 5 demo tenants (including one tenant-wide entry). */
export const SERVICE_CATALOGUE_ITEMS: readonly ServiceCatalogueItem[] = [
  item(
    CAT.lsWelfare,
    [LS, I.littleSteps, "LS-WEL-01", "Child Welfare & Dietary Care"],
    ["welfare", ["guardian", "staff"], "owner", 4, 24],
  ),
  item(
    CAT.lsFees,
    [LS, I.littleSteps, "LS-FIN-01", "Fee Receipt & Billing Query"],
    ["finance", ["guardian"], "admin", 12, 48],
  ),
  item(
    CAT.rvIt,
    [RV, null, "RV-IT-01", "Campus Device & Sign-In Support"],
    ["it", ["learner", "staff"], "admin", 4, 24],
  ),
  item(
    CAT.rvFacilities,
    [RV, I.riversideSchool, "RV-FAC-01", "Classroom & Site Maintenance"],
    ["facilities", ["staff", "guardian"], "admin", 8, 48],
  ),
  item(
    CAT.nbAcademic,
    [NB, I.northbridge, "NB-ACD-01", "Academic Advising & Transcript Request"],
    ["academic", ["learner"], "teacher", 12, 72],
  ),
  item(
    CAT.nbHr,
    [NB, I.northbridge, "NB-HR-01", "Faculty HR & Payroll Documentation"],
    ["hr", ["staff"], "admin", 8, 48],
  ),
  item(
    CAT.axPublic,
    [AX, I.apex, "AX-OTH-01", "Admissions & Public Information Desk"],
    ["other", ["public", "guardian"], "admin", 8, 48],
  ),
  item(
    CAT.axAcademic,
    [AX, I.apex, "AX-ACD-01", "Batch Transfer & Study Material"],
    ["academic", ["learner", "guardian"], "teacher", 12, 48],
  ),
  item(
    CAT.hmFacilities,
    [HM, I.harmony, "HM-FAC-01", "Practice Room & Instrument Support"],
    ["facilities", ["learner", "staff"], "admin", 4, 24],
  ),
  item(
    CAT.hmFinance,
    [HM, I.harmony, "HM-FIN-01", "Lesson Billing & Refund Desk"],
    ["finance", ["learner", "guardian"], "admin", 12, 72],
  ),
];

interface RequestExtras {
  anon?: boolean;
  named?: readonly string[];
  first?: string | null;
  res?: string | null;
  breached?: boolean;
  files?: readonly string[];
}

const req = (
  id: string,
  meta: readonly [string, string, Kind, Priority, Status],
  who: readonly [string | null, string | null, string | null],
  copy: readonly [string, string],
  dates: readonly [string, string, string],
  x: RequestExtras = {},
): ServiceRequest => ({
  id,
  tenantId: meta[0],
  reference: meta[1],
  kind: meta[2],
  catalogueItemId: who[0],
  raisedByPersonId: who[1],
  anonymous: x.anon ?? false,
  subject: copy[0],
  body: copy[1],
  namedPersonIds: [...(x.named ?? [])],
  assignedToStaffProfileId: who[2],
  priority: meta[3],
  status: meta[4],
  firstRespondedAt: x.first ?? null,
  resolvedAt: x.res ?? null,
  dueBy: dates[1],
  slaBreached: x.breached ?? false,
  attachmentFileIds: [...(x.files ?? [])],
  createdAt: dates[0],
  updatedAt: dates[2],
});

/** M63 requests, complaints and one anonymous grievance routed around its named staff member. */
export const SERVICE_REQUESTS: readonly ServiceRequest[] = [
  req(
    REQ.lsDietary,
    [LS, "SR-0001", "request", "normal", "resolved"],
    [CAT.lsWelfare, PER.lsSunita, lsPriya],
    [
      "Afternoon snack menu confirmation",
      "Please confirm the weekly vegetarian snack rotation for the nursery room.",
    ],
    ["2026-09-07T04:30:00Z", "2026-09-08T04:30:00Z", "2026-09-07T10:30:00Z"],
    { first: "2026-09-07T06:00:00Z", res: "2026-09-07T10:30:00Z" },
  ),
  req(
    REQ.lsReceipt,
    [LS, "SR-0002", "request", "low", "closed"],
    [CAT.lsFees, PER.lsDeepak, lsPriya],
    [
      "Duplicate term fee receipt",
      "Requesting a duplicate receipt copy for Term 2 tuition payment records.",
    ],
    ["2026-09-02T05:00:00Z", "2026-09-04T05:00:00Z", "2026-09-03T11:00:00Z"],
    { first: "2026-09-02T08:00:00Z", res: "2026-09-03T06:00:00Z" },
  ),
  req(
    REQ.rvTablet,
    [RV, "SR-0001", "request", "high", "in_progress"],
    [CAT.rvIt, PER.rvOliver, rvAmira],
    [
      "Library tablet sign-in reset",
      "The shared library tablet prompts for re-enrolment when opening the reading portal.",
    ],
    ["2026-09-10T09:00:00Z", "2026-09-11T09:00:00Z", "2026-09-11T11:00:00Z"],
    { first: "2026-09-10T10:30:00Z", breached: true, files: [FILE.rvTabletScreen] },
  ),
  req(
    REQ.rvGrievance,
    [RV, "SR-0002", "grievance", "urgent", "in_progress"],
    [null, null, rvHelen],
    [
      "Anonymous conduct concern in science block",
      "Formal anonymous concern regarding abrupt classroom conduct and inconsistent marking expectations during practical lessons.",
    ],
    ["2026-09-12T10:00:00Z", "2026-09-19T10:00:00Z", "2026-09-12T11:30:00Z"],
    { anon: true, named: [PER.rvTom], first: "2026-09-12T11:30:00Z" },
  ),
  req(
    REQ.nbTranscript,
    [NB, "SR-0001", "request", "normal", "waiting"],
    [CAT.nbAcademic, PER.nbSofia, nbElena],
    [
      "Unofficial semester transcript copy",
      "Requesting an unofficial credit summary for an internship application packet.",
    ],
    ["2026-09-09T14:00:00Z", "2026-09-12T14:00:00Z", "2026-09-10T15:00:00Z"],
    { first: "2026-09-09T16:30:00Z", files: [FILE.nbChecklist] },
  ),
  req(
    REQ.nbLabNoise,
    [NB, "SR-0002", "complaint", "high", "open"],
    [null, PER.nbAiden, nbRobert],
    [
      "Evening study hall noise complaint",
      "Equipment maintenance near the quiet reading room disrupted scheduled evening study hours.",
    ],
    ["2026-09-14T18:00:00Z", "2026-09-17T18:00:00Z", "2026-09-14T18:00:00Z"],
  ),
  req(
    REQ.axBatch,
    [AX, "SR-0001", "request", "normal", "open"],
    [CAT.axAcademic, PER.axArun, axMeena],
    [
      "Weekend mock test workbook pack",
      "Requesting a printed copy of the physics practice workbook for the morning batch.",
    ],
    ["2026-09-11T05:30:00Z", "2026-09-13T05:30:00Z", "2026-09-11T05:30:00Z"],
  ),
  req(
    REQ.axBrochure,
    [AX, "SR-0002", "request", "low", "withdrawn"],
    [CAT.axPublic, PER.axLakshmi, null],
    [
      "Schedule enquiry for term two batch",
      "Withdrawn after receiving the updated timetable handout at the front desk.",
    ],
    ["2026-09-08T06:00:00Z", "2026-09-10T06:00:00Z", "2026-09-08T07:30:00Z"],
  ),
  req(
    REQ.hmPiano,
    [HM, "SR-0001", "request", "normal", "resolved"],
    [CAT.hmFacilities, PER.hmRachel, hmDaniel],
    [
      "Studio B upright piano tuning",
      "Upper register keys in Studio B drift out of tune during evening rehearsal slots.",
    ],
    ["2026-09-04T02:00:00Z", "2026-09-05T02:00:00Z", "2026-09-04T09:00:00Z"],
    { first: "2026-09-04T03:30:00Z", res: "2026-09-04T09:00:00Z", files: [FILE.hmStudioNote] },
  ),
  req(
    REQ.hmScheduleComplaint,
    [HM, "SR-0002", "complaint", "high", "resolved"],
    [null, PER.hmMei, hmWeiLing],
    [
      "Late notice for studio schedule change",
      "Lesson room relocation notice arrived too close to the afternoon session start time.",
    ],
    ["2026-09-06T03:00:00Z", "2026-09-08T03:00:00Z", "2026-09-06T10:00:00Z"],
    { first: "2026-09-06T04:30:00Z", res: "2026-09-06T10:00:00Z" },
  ),
];
