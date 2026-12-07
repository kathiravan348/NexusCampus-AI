import type {
  InstitutionType,
  StatutoryReturnField,
  StatutoryReturnPack,
  StatutoryReturnRun,
} from "@nexus/contracts";
import { STAFF_EMPLOYMENTS } from "./hr";
import { STAFF_EMPLOYMENT as STAFF } from "./ids-stage5-people";
import {
  STATUTORY_RETURN_FILE as FILE,
  STATUTORY_RETURN_PACK as PACK,
  STATUTORY_RETURN_RUN as RUN,
} from "./ids-stage5-returns";
import { CREATED_AT, INSTITUTIONS, UPDATED_AT } from "./tenants";

const stamps = { createdAt: CREATED_AT, updatedAt: UPDATED_AT } as const;

function employment(id: string) {
  const row = STAFF_EMPLOYMENTS.find((staff) => staff.id === id);
  if (!row) throw new Error(`Missing employment ${id}`);
  return row;
}

function institutionFor(tenantId: string) {
  const row = INSTITUTIONS.find((inst) => inst.tenantId === tenantId);
  if (!row) throw new Error(`Missing institution for ${tenantId}`);
  return row;
}

const field = (
  key: string,
  label: string,
  required: boolean,
  sourceModule: string,
): StatutoryReturnField => ({ key, label, required, sourceModule });

function pack(
  id: string,
  meta: readonly [
    code: string,
    countryCode: string,
    name: string,
    authority: string,
    version: number,
  ],
  window: readonly [effectiveFrom: string, effectiveTo: string | null],
  institutionTypes: readonly InstitutionType[],
  source: string,
  fields: readonly StatutoryReturnField[],
): StatutoryReturnPack {
  return {
    id,
    code: meta[0],
    countryCode: meta[1],
    name: meta[2],
    authority: meta[3],
    version: meta[4],
    effectiveFrom: window[0],
    effectiveTo: window[1],
    institutionTypes: [...institutionTypes],
    fields: [...fields],
    source,
    demo: true,
    createdAt: CREATED_AT,
  };
}

export const STATUTORY_RETURN_PACKS: readonly StatutoryReturnPack[] = [
  pack(
    PACK.inEy,
    [
      "IN-ICDS-EY-2026",
      "IN",
      "Early Childhood Centre Annual Return (Demo)",
      "Ministry of Women and Child Development (Demo)",
      1,
    ],
    ["2026-04-01", "2027-03-31"],
    ["ey"],
    "Demo pack modelled on India early childhood centre reporting fields",
    [
      field("centre_registration_code", "Centre registration code", true, "M01"),
      field("enrolled_learner_count", "Enrolled learner count", true, "M13"),
      field("learner_admission_date", "Learner admission date", true, "M13"),
      field("educator_qualification_code", "Educator qualification code", true, "M47"),
      field("early_years_group_ratio", "Educator to learner group ratio", false, "M12"),
    ],
  ),
  pack(
    PACK.gbK12,
    [
      "GB-DFE-CENSUS-2026",
      "GB",
      "Autumn School Census Return (Demo)",
      "Department for Education (Demo)",
      2,
    ],
    ["2026-09-01", "2027-07-31"],
    ["k12", "grp"],
    "Demo pack modelled on England school census reporting specification",
    [
      field("school_urn", "Unique reference number", true, "M01"),
      field("pupil_enrolment_status", "Pupil enrolment status", true, "M13"),
      field("subject_course_code", "Subject course code", true, "M30"),
      field("staff_contract_type", "Staff contract type", true, "M47"),
      field("attendance_term_sessions", "Term attendance sessions", false, "M17"),
    ],
  ),
  pack(
    PACK.usHe,
    [
      "US-IPEDS-FALL-2026",
      "US",
      "Higher Education Fall Enrolment Return (Demo)",
      "National Center for Education Statistics (Demo)",
      1,
    ],
    ["2026-08-01", null],
    ["he"],
    "Demo pack modelled on US higher education fall enrolment survey",
    [
      field("institution_opeid", "Institution reporting identifier", true, "M01"),
      field("student_level_code", "Student academic level code", true, "M13"),
      field("course_credit_hours", "Course credit hours", true, "M30"),
      field("faculty_appointment_status", "Faculty appointment status", true, "M47"),
      field("degree_program_cip", "Degree program classification code", false, "M12"),
    ],
  ),
  pack(
    PACK.inTp,
    [
      "IN-COACHING-REG-2026",
      "IN",
      "Coaching Centre Compliance Return (Demo)",
      "State Education Directorate (Demo)",
      1,
    ],
    ["2026-04-01", "2027-06-30"],
    ["tp"],
    "Demo pack modelled on India coaching centre registration guidelines",
    [
      field("registration_certificate_no", "Registration certificate number", true, "M01"),
      field("batch_capacity_limit", "Batch capacity limit", true, "M12"),
      field("faculty_employment_status", "Faculty employment status", true, "M47"),
      field("course_syllabus_code", "Course syllabus code", true, "M30"),
      field("learner_age_band", "Learner age band confirmation", true, "M13"),
    ],
  ),
  pack(
    PACK.sgSk,
    [
      "SG-CPE-SKILLS-2026",
      "SG",
      "Private Academy Annual Return (Demo)",
      "SkillsFuture Singapore (Demo)",
      1,
    ],
    ["2026-01-01", "2026-12-31"],
    ["sk"],
    "Demo pack modelled on Singapore private education annual reporting",
    [
      field("academy_uen_code", "Registered entity code", true, "M01"),
      field("enrolled_learner_roster", "Enrolled learner roster", true, "M13"),
      field("instructor_deployment_status", "Instructor deployment status", true, "M47"),
      field("course_module_hours", "Course module hours", true, "M30"),
      field("calendar_session_count", "Annual calendar session count", false, "M01"),
    ],
  ),
];

type RunExtras = Partial<
  Pick<
    StatutoryReturnRun,
    | "errorCount"
    | "warningCount"
    | "outputFileId"
    | "submittedAt"
    | "authorityReference"
    | "rejectionNote"
  >
> & { submittedBy?: string };

function run(
  id: string,
  packId: string,
  periodLabel: string,
  status: StatutoryReturnRun["status"],
  preparedBy: string,
  extras: RunExtras = {},
): StatutoryReturnRun {
  const preparer = employment(preparedBy);
  const { submittedBy, ...rest } = extras;
  return {
    id,
    tenantId: preparer.tenantId,
    institutionId: institutionFor(preparer.tenantId).id,
    packId,
    periodLabel,
    status,
    preparedByStaffProfileId: preparer.staffProfileId,
    errorCount: 0,
    warningCount: 0,
    outputFileId: null,
    submittedByStaffProfileId: submittedBy ? employment(submittedBy).staffProfileId : null,
    submittedAt: null,
    authorityReference: null,
    rejectionNote: null,
    ...rest,
    ...stamps,
  };
}

export const STATUTORY_RETURN_RUNS: readonly StatutoryReturnRun[] = [
  run(RUN.lsTerm1Accepted, PACK.inEy, "2026-27 Term 1", "accepted", STAFF.lsArjun, {
    outputFileId: FILE.lsTerm1,
    submittedBy: STAFF.lsPriya,
    submittedAt: "2026-10-05T09:00:00Z",
    authorityReference: "ICDS-KA-2026-0142",
  }),
  run(RUN.lsTerm2Draft, PACK.inEy, "2026-27 Term 2", "draft", STAFF.lsPriya),
  run(RUN.rvAutumnNeedsFixes, PACK.gbK12, "Autumn 2026", "needs_fixes", STAFF.rvTom, {
    errorCount: 2,
    warningCount: 1,
  }),
  run(RUN.rvAutumnReady, PACK.gbK12, "Autumn 2026 (North)", "ready", STAFF.rvAmira, {
    warningCount: 1,
    outputFileId: FILE.rvAutumnReady,
  }),
  run(RUN.nbFallSubmitted, PACK.usHe, "Fall 2026", "submitted", STAFF.nbElena, {
    outputFileId: FILE.nbFall,
    submittedBy: STAFF.nbRobert,
    submittedAt: "2026-10-20T15:00:00Z",
    authorityReference: "IPEDS-NY-2026-8810",
  }),
  run(RUN.axBatch1Validating, PACK.inTp, "2026-27 Batch 1", "validating", STAFF.axMeena, {
    warningCount: 1,
  }),
  run(RUN.hmAnnualRejected, PACK.sgSk, "2026 Annual", "rejected", STAFF.hmDaniel, {
    errorCount: 1,
    outputFileId: FILE.hmAnnual,
    submittedBy: STAFF.hmWeiLing,
    submittedAt: "2026-11-04T08:30:00Z",
    authorityReference: "SSG-2026-0419",
    rejectionNote: "Instructor deployment count does not match the active roster at cutoff.",
  }),
];
