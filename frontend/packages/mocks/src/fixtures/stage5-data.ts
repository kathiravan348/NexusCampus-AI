import * as appraisal from "./appraisal";
import * as appraisalDetails from "./appraisal-2";
import * as attendance from "./staff-attendance";
import * as cover from "./cover";
import * as hr from "./hr";
import * as payroll from "./payroll";
import * as payrollOutputs from "./payroll-outputs";
import * as recruitment from "./recruitment";
import * as recruitmentDetails from "./recruitment-2";

/** Rows stored by the Stage 5 backend seed, in their mock contract shape. */
export function stage5Fixtures() {
  return {
    positions: hr.POSITIONS,
    staffEmployments: hr.STAFF_EMPLOYMENTS,
    onboardingTasks: hr.ONBOARDING_TASKS,
    jobPosts: recruitment.JOB_POSTS,
    applicants: recruitment.APPLICANTS,
    cvScreeningSuggestions: recruitmentDetails.CV_SCREENING_SUGGESTIONS,
    interviews: recruitmentDetails.INTERVIEWS,
    offers: recruitmentDetails.OFFERS,
    shifts: attendance.SHIFTS,
    shiftAssignments: attendance.SHIFT_ASSIGNMENTS,
    staffClockEvents: attendance.STAFF_CLOCK_EVENTS,
    staffAttendanceDays: attendance.STAFF_ATTENDANCE_DAYS,
    leaveTypes: attendance.LEAVE_TYPES,
    leavePolicies: attendance.LEAVE_POLICIES,
    leaveBalances: attendance.LEAVE_BALANCES,
    staffLeaveRequests: attendance.STAFF_LEAVE_REQUESTS,
    payrollRulePacks: payroll.PAYROLL_RULE_PACKS,
    salaryStructures: payroll.SALARY_STRUCTURES,
    payRuns: payroll.PAY_RUNS,
    payslips: payroll.PAYSLIPS,
    statutoryFilings: payrollOutputs.STATUTORY_FILINGS,
    bankPaymentFiles: payrollOutputs.BANK_PAYMENT_FILES,
    payrollAnomalyFlags: payrollOutputs.PAYROLL_ANOMALY_FLAGS,
    appraisalCycles: appraisal.APPRAISAL_CYCLES,
    staffGoals: appraisal.STAFF_GOALS,
    staffObservations: appraisal.STAFF_OBSERVATIONS,
    appraisalReviews: appraisalDetails.APPRAISAL_REVIEWS,
    pdCourses: appraisalDetails.PD_COURSES,
    staffCertifications: appraisalDetails.STAFF_CERTIFICATIONS,
    appraisalAiSuggestions: appraisalDetails.APPRAISAL_AI_SUGGESTIONS,
    coverRequests: cover.COVER_REQUESTS,
    coverProposals: cover.COVER_PROPOSALS,
    coverAssignments: cover.COVER_ASSIGNMENTS,
    coverFairnessRules: cover.COVER_FAIRNESS_RULES,
  };
}
