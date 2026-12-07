import type {
  Policy,
  PolicyAcknowledgement,
  PolicyAcknowledgementSubject,
  PolicyAudience,
  PolicyCategory,
  PolicyVersion,
  PolicyVersionStatus,
} from "@nexus/contracts";
import { STAFF_EMPLOYMENTS } from "./hr";
import { INSTITUTION as I, PERSON as PER, TENANT } from "./ids";
import { LEARNER } from "./ids-stage3";
import {
  GOVERNANCE_BODY as B,
  POLICY as P,
  POLICY_ACKNOWLEDGEMENT as ACK,
  POLICY_ACKNOWLEDGEMENT_CLIENT as ACK_CLIENT,
  POLICY_FILE as PF,
  POLICY_VERSION as PV,
} from "./ids-stage5-governance";
import { STAFF_EMPLOYMENT as E } from "./ids-stage5-people";
import { LEARNERS } from "./learner-records";
import { ROLE_PROFILES } from "./role-profiles";
import { CREATED_AT, UPDATED_AT } from "./tenants";

const stamps = { createdAt: CREATED_AT, updatedAt: UPDATED_AT } as const;
const { littleSteps: LS, riverside: RV, northbridge: NB, apex: AX, harmony: HM } = TENANT;

function staffId(employmentId: string): string {
  const row = STAFF_EMPLOYMENTS.find((emp) => emp.id === employmentId);
  if (!row) throw new Error(`Missing staff employment ${employmentId}`);
  return row.staffProfileId;
}

function guardianId(personId: string): string {
  const row = ROLE_PROFILES.find((p) => p.personId === personId && p.kind === "guardian");
  if (!row) throw new Error(`Missing guardian profile for ${personId}`);
  return row.id;
}

function learnerId(id: string): string {
  const row = LEARNERS.find((learner) => learner.id === id);
  if (!row) throw new Error(`Missing learner ${id}`);
  return row.id;
}

function policy(
  id: string,
  at: readonly [string, string | null],
  code: string,
  title: string,
  category: PolicyCategory,
  ownerEmploymentId: string,
): Policy {
  return {
    id,
    tenantId: at[0],
    institutionId: at[1],
    code,
    title,
    category,
    ownerStaffProfileId: staffId(ownerEmploymentId),
    reviewEveryMonths: 6,
    active: true,
    ...stamps,
  };
}

export const POLICIES: readonly Policy[] = [
  policy(
    P.lsSafeguarding,
    [LS, I.littleSteps],
    "LS-SAFE-01",
    "Safeguarding and Early Years Protection Policy",
    "safeguarding",
    E.lsPriya,
  ),
  policy(
    P.rvSafeguarding,
    [RV, null],
    "RV-SAFE-01",
    "Group Safeguarding Policy",
    "safeguarding",
    E.rvHelen,
  ),
  policy(
    P.rvFinance,
    [RV, null],
    "RV-FIN-01",
    "Financial Delegation and Reserves Policy",
    "finance",
    E.rvHelen,
  ),
  policy(
    P.nbAcademic,
    [NB, I.northbridge],
    "NB-ACAD-01",
    "Academic Integrity Policy",
    "academic",
    E.nbRobert,
  ),
  policy(P.nbHr, [NB, I.northbridge], "NB-HR-01", "Faculty Code of Conduct", "hr", E.nbRobert),
  policy(
    P.axItData,
    [AX, I.apex],
    "AX-IT-01",
    "IT and Assessment Data Handling Policy",
    "it_data",
    E.axKarthik,
  ),
  policy(
    P.hmHealthSafety,
    [HM, I.harmony],
    "HM-HS-01",
    "Studio Health and Safety Policy",
    "health_safety",
    E.hmWeiLing,
  ),
  policy(
    P.hmOther,
    [HM, I.harmony],
    "HM-OTH-01",
    "Instrument Loan and Practice Room Policy",
    "other",
    E.hmWeiLing,
  ),
];

interface VersionExtras {
  approved?: readonly [string, string, string | null, string, string];
  ack?: readonly [readonly PolicyAudience[], number];
}

function version(
  key: keyof typeof PV,
  policyId: string,
  num: number,
  status: PolicyVersionStatus,
  changeSummary: string,
  x: VersionExtras = {},
): PolicyVersion {
  const parent = POLICIES.find((row) => row.id === policyId);
  if (!parent) throw new Error(`Missing policy ${policyId}`);
  const approvedAt = x.approved?.[1] ?? null;
  return {
    id: PV[key],
    tenantId: parent.tenantId,
    policyId,
    version: num,
    fileId: PF[key],
    changeSummary,
    status,
    approvedByStaffProfileId: x.approved ? staffId(x.approved[0]) : null,
    approvedAt,
    approvingBodyId: x.approved?.[2] ?? null,
    effectiveFrom: x.approved?.[3] ?? null,
    nextReviewOn: x.approved?.[4] ?? null,
    acknowledgementRequired: x.ack !== undefined,
    audiences: x.ack ? [...x.ack[0]] : [],
    acknowledgeWithinDays: x.ack?.[1] ?? null,
    createdAt: CREATED_AT,
    updatedAt: approvedAt && approvedAt > UPDATED_AT ? approvedAt : UPDATED_AT,
  };
}

export const POLICY_VERSIONS: readonly PolicyVersion[] = [
  version("lsSafeV1", P.lsSafeguarding, 1, "superseded", "Initial 2026-27 safeguarding baseline.", {
    approved: [E.lsPriya, "2026-06-05T06:00:00Z", B.lsBoard, "2026-06-15", "2026-12-15"],
  }),
  version(
    "lsSafeV2",
    P.lsSafeguarding,
    2,
    "approved",
    "Updated pickup verification guidance and guardian acknowledgement requirement.",
    {
      approved: [E.lsPriya, "2026-10-18T08:30:00Z", B.lsBoard, "2026-10-20", "2027-03-20"],
      ack: [["all_staff", "guardians"], 14],
    },
  ),
  version(
    "rvSafeV1",
    P.rvSafeguarding,
    1,
    "superseded",
    "Start-of-year group safeguarding baseline.",
    {
      approved: [E.rvHelen, "2026-09-02T09:00:00Z", B.rvBoard, "2026-09-05", "2027-03-05"],
      ack: [["all_staff", "governors"], 14],
    },
  ),
  version(
    "rvSafeV2",
    P.rvSafeguarding,
    2,
    "approved",
    "Added annual governor and guardian acknowledgement schedule.",
    {
      approved: [E.rvHelen, "2026-10-12T10:30:00Z", B.rvBoard, "2026-10-15", "2027-04-15"],
      ack: [["all_staff", "governors", "guardians"], 14],
    },
  ),
  version("rvFinV1", P.rvFinance, 1, "draft", "Draft approval thresholds for campus purchases."),
  version(
    "nbAcadV1",
    P.nbAcademic,
    1,
    "approved",
    "Approved academic honesty guidelines for 2026-27.",
    {
      approved: [E.nbRobert, "2026-10-15T16:30:00Z", B.nbSenate, "2026-10-20", "2027-04-20"],
      ack: [["teaching_staff", "learners"], 21],
    },
  ),
  version(
    "nbAcadV2",
    P.nbAcademic,
    2,
    "draft",
    "Draft appendix on AI-assisted study disclosures for spring semester.",
    { ack: [["teaching_staff", "learners"], 21] },
  ),
  version("nbHrV1", P.nbHr, 1, "approved", "Annual faculty conduct and disclosure standards.", {
    approved: [E.nbRobert, "2026-09-04T15:00:00Z", null, "2026-09-08", "2027-03-08"],
    ack: [["all_staff", "teaching_staff"], 30],
  }),
  version("axItV1", P.axItData, 1, "approved", "Rules for mock test devices and learner records.", {
    approved: [E.axKarthik, "2026-10-22T06:00:00Z", B.axCommittee, "2026-10-25", "2027-04-25"],
    ack: [["all_staff", "learners"], 15],
  }),
  version("hmHsV1", P.hmHealthSafety, 1, "superseded", "Initial 2026 studio safety guidelines.", {
    approved: [E.hmWeiLing, "2026-01-28T04:00:00Z", B.hmBoard, "2026-02-01", "2026-08-01"],
  }),
  version(
    "hmHsV2",
    P.hmHealthSafety,
    2,
    "approved",
    "Updated electrical inspection routine for practice rooms.",
    {
      approved: [E.hmWeiLing, "2026-06-22T04:30:00Z", B.hmBoard, "2026-06-25", "2026-12-25"],
      ack: [["all_staff", "learners", "guardians"], 14],
    },
  ),
  version(
    "hmOtherV1",
    P.hmOther,
    1,
    "approved",
    "Guidelines for shared practice rooms and loans.",
    {
      approved: [E.hmWeiLing, "2026-03-10T04:00:00Z", null, "2026-03-15", "2026-09-15"],
    },
  ),
];

function ack(
  key: keyof typeof ACK,
  policyVersionId: string,
  subject: PolicyAcknowledgementSubject,
  acknowledgedAt: string,
): PolicyAcknowledgement {
  const row = POLICY_VERSIONS.find((item) => item.id === policyVersionId);
  if (!row) throw new Error(`Missing policy version ${policyVersionId}`);
  return {
    id: ACK[key],
    tenantId: row.tenantId,
    policyVersionId,
    subject,
    acknowledgedAt,
    clientId: ACK_CLIENT[key],
    createdAt: acknowledgedAt,
  };
}

const staffAck = (k: keyof typeof ACK, v: string, empId: string, at: string) =>
  ack(k, v, { kind: "staff", id: staffId(empId) }, at);
const learnerAck = (k: keyof typeof ACK, v: string, lrnId: string, at: string) =>
  ack(k, v, { kind: "learner", id: learnerId(lrnId) }, at);
const guardianAck = (k: keyof typeof ACK, v: string, personId: string, at: string) =>
  ack(k, v, { kind: "guardian", id: guardianId(personId) }, at);

export const POLICY_ACKNOWLEDGEMENTS: readonly PolicyAcknowledgement[] = [
  staffAck("lsStaffArjun", PV.lsSafeV2, E.lsArjun, "2026-10-21T05:00:00Z"),
  guardianAck("lsGuardianSunita", PV.lsSafeV2, PER.lsSunita, "2026-10-22T07:15:00Z"),
  staffAck("rvStaffTom", PV.rvSafeV2, E.rvTom, "2026-10-16T08:30:00Z"),
  guardianAck("rvGuardianGrace", PV.rvSafeV2, PER.rvGrace, "2026-10-17T18:00:00Z"),
  staffAck("nbStaffElena", PV.nbAcadV1, E.nbElena, "2026-10-21T14:00:00Z"),
  learnerAck("nbLearnerJordan", PV.nbAcadV1, LEARNER.nbJordan, "2026-10-22T15:30:00Z"),
  staffAck("axStaffMeena", PV.axItV1, E.axMeena, "2026-10-26T05:30:00Z"),
  learnerAck("axLearnerArun", PV.axItV1, LEARNER.axArun, "2026-10-27T08:00:00Z"),
  staffAck("hmStaffDaniel", PV.hmHsV2, E.hmDaniel, "2026-06-26T03:00:00Z"),
  learnerAck("hmLearnerRachel", PV.hmHsV2, LEARNER.hmRachel, "2026-06-27T04:30:00Z"),
  guardianAck("hmGuardianMei", PV.hmHsV2, PER.hmMei, "2026-06-28T06:00:00Z"),
];
