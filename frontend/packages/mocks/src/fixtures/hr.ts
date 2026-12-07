import type {
  EmploymentStatus,
  EmploymentType,
  LeftReason,
  OnboardingTask,
  OnboardingTaskKind,
  Position,
  PositionStatus,
  StaffEmployment,
} from "@nexus/contracts";
import { CAMPUS as C, INSTITUTION as I, PERSON as PER, TENANT } from "./ids";
import { ONBOARDING_TASK as T, POSITION as P, STAFF_EMPLOYMENT as E } from "./ids-stage5-people";
import { ROLE_PROFILES } from "./role-profiles";
import { CREATED_AT, UPDATED_AT } from "./tenants";

const stamps = { createdAt: CREATED_AT, updatedAt: UPDATED_AT } as const;
const { littleSteps: LS, riverside: RV, northbridge: NB, apex: AX, harmony: HM } = TENANT;

const ORG = {
  [LS]: I.littleSteps,
  [RV]: I.riversideSchool,
  [NB]: I.northbridge,
  [AX]: I.apex,
  [HM]: I.harmony,
} as const;
type TenantId = keyof typeof ORG;

function staffProfile(personId: string) {
  const row = ROLE_PROFILES.find((p) => p.personId === personId && p.kind === "staff");
  if (!row) throw new Error(`Missing staff role profile for ${personId}`);
  return row;
}

const pos = (
  id: string,
  at: readonly [TenantId, string | null],
  info: readonly [string, string, string],
  cap: readonly [EmploymentType, number, number, PositionStatus],
): Position => ({
  id,
  tenantId: at[0],
  institutionId: ORG[at[0]],
  campusId: at[1],
  code: info[0],
  title: info[1],
  department: info[2],
  employmentType: cap[0],
  headcount: cap[1],
  filledCount: cap[2],
  status: cap[3],
  ...stamps,
});

export const POSITIONS: readonly Position[] = [
  pos(
    P.lsDirector,
    [LS, null],
    ["EY-DIR", "Centre Director", "Leadership"],
    ["permanent", 1, 1, "closed"],
  ),
  pos(
    P.lsEducator,
    [LS, C.littleSteps],
    ["EY-EDU", "Early Years Educator", "Early Years"],
    ["permanent", 2, 0, "open"],
  ),
  pos(
    P.rvPrincipal,
    [RV, null],
    ["RV-HEAD", "Head of School", "Leadership"],
    ["permanent", 1, 1, "closed"],
  ),
  pos(
    P.rvTeacher,
    [RV, C.riversideNorth],
    ["RV-TCH", "Subject Teacher", "Academics"],
    ["permanent", 3, 2, "open"],
  ),
  pos(
    P.rvLabTech,
    [RV, C.riversideSouth],
    ["RV-LAB", "Science Lab Technician", "Sciences"],
    ["fixed_term", 1, 0, "frozen"],
  ),
  pos(
    P.nbDean,
    [NB, null],
    ["NB-DEAN", "Dean of Studies", "Academic Affairs"],
    ["permanent", 1, 1, "closed"],
  ),
  pos(
    P.nbLecturer,
    [NB, C.northbridge],
    ["NB-LEC", "Lecturer in Computer Science", "Computer Science"],
    ["permanent", 3, 2, "open"],
  ),
  pos(
    P.nbVisiting,
    [NB, C.northbridge],
    ["NB-VIS", "Visiting Research Fellow", "Computer Science"],
    ["visiting", 1, 0, "open"],
  ),
  pos(
    P.axDirector,
    [AX, null],
    ["AX-DIR", "Academic Director", "Leadership"],
    ["permanent", 1, 1, "closed"],
  ),
  pos(
    P.axFaculty,
    [AX, C.apex],
    ["AX-FAC", "Senior Test Prep Faculty", "Faculty"],
    ["contract", 2, 1, "open"],
  ),
  pos(
    P.hmPrincipal,
    [HM, null],
    ["HM-DIR", "Academy Principal", "Leadership"],
    ["permanent", 1, 1, "closed"],
  ),
  pos(
    P.hmInstructor,
    [HM, C.harmony],
    ["HM-INS", "Music Instructor", "Instruction"],
    ["part_time", 2, 1, "open"],
  ),
];

interface EmpExtras {
  type?: EmploymentType;
  end?: string;
  prob?: string;
  status?: EmploymentStatus;
  left?: LeftReason;
  mgr?: string;
  last4?: readonly [string | null, string | null];
}

const emp = (
  id: string,
  personId: string,
  positionId: string,
  no: string,
  start: string,
  x: EmpExtras = {},
): StaffEmployment => {
  const profile = staffProfile(personId);
  return {
    id,
    tenantId: profile.tenantId,
    staffProfileId: profile.id,
    positionId,
    employeeNumber: no,
    employmentType: x.type ?? "permanent",
    startDate: start,
    endDate: x.end ?? null,
    probationEndsOn: x.prob ?? null,
    status: x.status ?? "active",
    leftReason: x.left ?? null,
    lineManagerStaffProfileId: x.mgr ? staffProfile(x.mgr).id : null,
    bankAccountLast4: x.last4?.[0] ?? null,
    taxIdLast4: x.last4?.[1] ?? null,
    ...stamps,
  };
};

/** One employment per staff role profile across all 5 demo tenants (D140 rule 3: last 4 only). */
export const STAFF_EMPLOYMENTS: readonly StaffEmployment[] = [
  emp(E.lsPriya, PER.lsPriya, P.lsDirector, "LS-001", "2026-06-01", {
    last4: ["4101", "8101"],
  }),
  emp(E.lsArjun, PER.lsArjun, P.lsEducator, "LS-002", "2026-07-01", {
    prob: "2026-10-01",
    status: "onboarding",
    mgr: PER.lsPriya,
  }),
  emp(E.rvHelen, PER.rvHelen, P.rvPrincipal, "RV-001", "2026-09-01", {
    last4: ["4201", "8201"],
  }),
  emp(E.rvTom, PER.rvTom, P.rvTeacher, "RV-002", "2026-09-01", {
    prob: "2026-12-01",
    mgr: PER.rvHelen,
    last4: ["4202", "8202"],
  }),
  emp(E.rvAmira, PER.rvAmira, P.rvTeacher, "RV-003", "2026-09-01", {
    type: "fixed_term",
    end: "2027-07-21",
    prob: "2026-12-01",
    mgr: PER.rvHelen,
    last4: ["4203", "8203"],
  }),
  emp(E.nbRobert, PER.nbRobert, P.nbDean, "NB-001", "2026-08-24", {
    last4: ["4301", "8301"],
  }),
  emp(E.nbElena, PER.nbElena, P.nbLecturer, "NB-002", "2026-08-24", {
    prob: "2026-11-24",
    mgr: PER.nbRobert,
    last4: ["4302", "8302"],
  }),
  emp(E.nbMarcus, PER.nbMarcus, P.nbLecturer, "NB-003", "2026-08-24", {
    type: "visiting",
    end: "2027-05-14",
    mgr: PER.nbRobert,
    last4: ["4303", "8303"],
  }),
  emp(E.axKarthik, PER.axKarthik, P.axDirector, "AX-001", "2026-09-01", {
    last4: ["4401", "8401"],
  }),
  emp(E.axMeena, PER.axMeena, P.axFaculty, "AX-002", "2026-09-01", {
    type: "contract",
    prob: "2026-12-01",
    mgr: PER.axKarthik,
    last4: ["4402", "8402"],
  }),
  emp(E.axSuresh, PER.axSuresh, P.axFaculty, "AX-003", "2026-09-01", {
    type: "contract",
    end: "2027-03-31",
    status: "on_notice",
    mgr: PER.axKarthik,
    last4: ["4403", "8403"],
  }),
  emp(E.hmWeiLing, PER.hmWeiLing, P.hmPrincipal, "HM-001", "2026-01-05", {
    last4: ["4501", "8501"],
  }),
  emp(E.hmDaniel, PER.hmDaniel, P.hmInstructor, "HM-002", "2026-01-12", {
    type: "part_time",
    prob: "2026-04-12",
    mgr: PER.hmWeiLing,
    last4: ["4502", "8502"],
  }),
  emp(E.hmPriya, PER.hmPriya, P.hmInstructor, "HM-003", "2026-01-12", {
    type: "part_time",
    end: "2026-10-31",
    prob: "2026-04-12",
    status: "left",
    left: "resigned",
    mgr: PER.hmWeiLing,
    last4: ["4503", null],
  }),
];

const lsPriya = staffProfile(PER.lsPriya).id;

const lsTask = (
  id: string,
  kind: OnboardingTaskKind,
  title: string,
  dueOn: string,
  ownerStaffProfileId: string | null = lsPriya,
  doneAt: string | null = null,
): OnboardingTask => ({
  id,
  tenantId: LS,
  staffEmploymentId: E.lsArjun,
  title,
  kind,
  ownerStaffProfileId,
  dueOn,
  doneAt,
  doneByStaffProfileId: doneAt ? lsPriya : null,
  createdAt: CREATED_AT,
});

export const ONBOARDING_TASKS: readonly OnboardingTask[] = [
  lsTask(
    T.lsDocument,
    "document",
    "Verify identity and qualification documents",
    "2026-07-05",
    lsPriya,
    "2026-07-03T06:30:00Z",
  ),
  lsTask(
    T.lsAccount,
    "account",
    "Provision campus sign-in and email",
    "2026-07-03",
    lsPriya,
    "2026-07-02T05:00:00Z",
  ),
  lsTask(T.lsTraining, "training", "Complete child safeguarding orientation", "2026-07-15"),
  lsTask(T.lsEquipment, "equipment", "Issue classroom tablet and staff badge", "2026-07-10"),
  lsTask(T.lsInduction, "induction", "Attend Little Steps parent-pickup induction", "2026-07-18"),
  lsTask(T.lsOther, "other", "Submit bank and tax confirmation for payroll", "2026-07-20", null),
];
