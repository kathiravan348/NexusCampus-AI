import type { StatutoryReturnIssue } from "@nexus/contracts";
import { STAFF_EMPLOYMENTS } from "./hr";
import { INSTITUTION } from "./ids";
import { CLASS_GROUP, LEARNER } from "./ids-stage3";
import { COURSE_SPACE } from "./ids-stage4-learning";
import { STAFF_EMPLOYMENT as STAFF } from "./ids-stage5-people";
import { STATUTORY_RETURN_ISSUE as ISSUE, STATUTORY_RETURN_RUN as RUN } from "./ids-stage5-returns";
import { STATUTORY_RETURN_RUNS } from "./statutory-returns";

function employment(id: string) {
  const row = STAFF_EMPLOYMENTS.find((staff) => staff.id === id);
  if (!row) throw new Error(`Missing employment ${id}`);
  return row;
}

function runById(id: string) {
  const row = STATUTORY_RETURN_RUNS.find((candidate) => candidate.id === id);
  if (!row) throw new Error(`Missing statutory return run ${id}`);
  return row;
}

function issue(
  id: string,
  runId: string,
  classification: readonly [
    StatutoryReturnIssue["severity"],
    StatutoryReturnIssue["kind"],
    fieldKey: string,
  ],
  recordRef: StatutoryReturnIssue["recordRef"],
  message: string,
  createdAt: string,
  resolved?: readonly [staffEmploymentId: string, resolvedAt: string],
): StatutoryReturnIssue {
  const target = runById(runId);
  return {
    id,
    tenantId: target.tenantId,
    runId: target.id,
    severity: classification[0],
    kind: classification[1],
    fieldKey: classification[2],
    recordRef,
    message,
    resolvedByStaffProfileId: resolved ? employment(resolved[0]).staffProfileId : null,
    resolvedAt: resolved?.[1] ?? null,
    createdAt,
  };
}

export const STATUTORY_RETURN_ISSUES: readonly StatutoryReturnIssue[] = [
  issue(
    ISSUE.lsLearnerResolved,
    RUN.lsTerm1Accepted,
    ["error", "missing", "learner_admission_date"],
    { entity: "learner", id: LEARNER.lsKavya },
    "Field learner_admission_date was missing on the referenced learner record.",
    "2026-10-02T09:00:00Z",
    [STAFF.lsPriya, "2026-10-03T10:30:00Z"],
  ),
  issue(
    ISSUE.rvLearnerMissing,
    RUN.rvAutumnNeedsFixes,
    ["error", "missing", "pupil_enrolment_status"],
    { entity: "learner", id: LEARNER.rvOliver },
    "Field pupil_enrolment_status is required for the autumn census return.",
    "2026-10-08T09:15:00Z",
  ),
  issue(
    ISSUE.rvStaffInvalid,
    RUN.rvAutumnNeedsFixes,
    ["error", "invalid", "staff_contract_type"],
    { entity: "staff", id: employment(STAFF.rvAmira).staffProfileId },
    "Field staff_contract_type does not match an allowed authority code.",
    "2026-10-08T09:20:00Z",
  ),
  issue(
    ISSUE.rvCourseWarning,
    RUN.rvAutumnNeedsFixes,
    ["warning", "inconsistent", "subject_course_code"],
    { entity: "course", id: COURSE_SPACE.rvY5Math },
    "Field subject_course_code differs from the prior term timetable code.",
    "2026-10-08T09:25:00Z",
  ),
  issue(
    ISSUE.rvReadyWarning,
    RUN.rvAutumnReady,
    ["warning", "missing", "attendance_term_sessions"],
    null,
    "Optional field attendance_term_sessions is blank for the current period.",
    "2026-10-09T11:00:00Z",
  ),
  issue(
    ISSUE.nbInstitutionResolved,
    RUN.nbFallSubmitted,
    ["warning", "inconsistent", "institution_opeid"],
    { entity: "institution", id: INSTITUTION.northbridge },
    "Field institution_opeid required confirmation against the reporting register.",
    "2026-10-17T10:00:00Z",
    [STAFF.nbRobert, "2026-10-18T14:00:00Z"],
  ),
  issue(
    ISSUE.axOtherWarning,
    RUN.axBatch1Validating,
    ["warning", "inconsistent", "batch_capacity_limit"],
    { entity: "other", id: CLASS_GROUP.axFoundation },
    "Field batch_capacity_limit is near the regional guideline threshold.",
    "2026-10-14T08:00:00Z",
  ),
  issue(
    ISSUE.hmStaffInconsistent,
    RUN.hmAnnualRejected,
    ["error", "inconsistent", "instructor_deployment_status"],
    { entity: "staff", id: employment(STAFF.hmPriya).staffProfileId },
    "Field instructor_deployment_status conflicts with the reporting cutoff roster.",
    "2026-11-05T09:00:00Z",
  ),
];
