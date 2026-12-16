import * as accreditation from "./accreditation";
import * as accreditationDetails from "./accreditation-2";
import * as aid from "./aid";
import * as aidDetails from "./aid-2";
import * as aidAwards from "./aid-awards";
import * as aidAwardDetails from "./aid-awards-2";
import * as appraisal from "./appraisal";
import * as appraisalDetails from "./appraisal-2";
import * as archive from "./archive";
import * as cover from "./cover";
import * as facilities from "./facilities";
import * as facilitiesDetails from "./facilities-2";
import * as governance from "./governance";
import * as governanceDetails from "./governance-2";
import * as hr from "./hr";
import * as inventory from "./inventory";
import * as inventoryAudits from "./inventory-audits";
import * as labs from "./lab-safety";
import * as labsDetails from "./lab-safety-2";
import * as payroll from "./payroll";
import * as payrollOutputs from "./payroll-outputs";
import * as policies from "./policies";
import * as procurement from "./procurement";
import * as procurementDetails from "./procurement-2";
import * as procurementOrders from "./procurement-orders";
import * as recruitment from "./recruitment";
import * as recruitmentDetails from "./recruitment-2";
import * as research from "./research";
import * as researchDetails from "./research-2";
import * as serviceDesk from "./service-desk";
import * as serviceDeskDetails from "./service-desk-2";
import * as attendance from "./staff-attendance";
import * as returns from "./statutory-returns";
import * as returnDetails from "./statutory-returns-2";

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
    inventoryStores: inventory.INVENTORY_STORES,
    stockItems: inventory.STOCK_ITEMS,
    stockLevels: inventory.STOCK_LEVELS,
    stockMovements: inventory.STOCK_MOVEMENTS,
    assets: inventory.ASSETS,
    stockCounts: inventoryAudits.STOCK_COUNTS,
    stockCountLines: inventoryAudits.STOCK_COUNT_LINES,
    assetAudits: inventoryAudits.ASSET_AUDITS,
    assetAuditLines: inventoryAudits.ASSET_AUDIT_LINES,
    stockReorderSuggestions: inventoryAudits.STOCK_REORDER_SUGGESTIONS,
    vendors: procurement.VENDORS,
    purchaseRequisitions: procurement.PURCHASE_REQUISITIONS,
    vendorQuotes: procurementDetails.VENDOR_QUOTES,
    procurementQuoteComparisons: procurementDetails.PROCUREMENT_QUOTE_COMPARISONS,
    purchaseOrders: procurementOrders.PURCHASE_ORDERS,
    goodsReceipts: procurementOrders.GOODS_RECEIPTS,
    vendorInvoices: procurementOrders.VENDOR_INVOICES,
    purchaseThreeWayMatches: procurementOrders.PURCHASE_THREE_WAY_MATCHES,
    facilityBookings: facilities.FACILITY_BOOKINGS,
    maintenanceTickets: facilities.MAINTENANCE_TICKETS,
    maintenancePlans: facilitiesDetails.MAINTENANCE_PLANS,
    maintenanceAiTriages: facilitiesDetails.MAINTENANCE_AI_TRIAGES,
    serviceCatalogueItems: serviceDesk.SERVICE_CATALOGUE_ITEMS,
    serviceRequests: serviceDesk.SERVICE_REQUESTS,
    serviceRequestEvents: serviceDeskDetails.SERVICE_REQUEST_EVENTS,
    serviceDeskAiSuggestions: serviceDeskDetails.SERVICE_DESK_AI_SUGGESTIONS,
    labSafetyLogEntries: labs.LAB_SAFETY_LOG_ENTRIES,
    labRiskChecks: labs.LAB_RISK_CHECKS,
    equipmentCalibrations: labs.EQUIPMENT_CALIBRATIONS,
    practicalCompetencies: labsDetails.PRACTICAL_COMPETENCIES,
    practicalLogEntries: labsDetails.PRACTICAL_LOG_ENTRIES,
    aidSponsors: aid.AID_SPONSORS,
    aidProgrammes: aid.AID_PROGRAMMES,
    aidApplications: aidDetails.AID_APPLICATIONS,
    aidMeansTests: aidDetails.AID_MEANS_TESTS,
    aidEligibilityMatches: aidAwardDetails.AID_ELIGIBILITY_MATCHES,
    aidAwards: aidAwards.AID_AWARDS,
    aidRenewalChecks: aidAwards.AID_RENEWAL_CHECKS,
    aidDisbursements: aidAwards.AID_DISBURSEMENTS,
    aidSponsorReports: aidAwardDetails.AID_SPONSOR_REPORTS,
    statutoryReturnPacks: returns.STATUTORY_RETURN_PACKS,
    statutoryReturnRuns: returns.STATUTORY_RETURN_RUNS,
    statutoryReturnIssues: returnDetails.STATUTORY_RETURN_ISSUES,
    archiveRecords: archive.ARCHIVE_RECORDS,
    archiveRecordVersions: archive.ARCHIVE_RECORD_VERSIONS,
    governanceBodies: governance.GOVERNANCE_BODIES,
    governanceMeetings: governance.GOVERNANCE_MEETINGS,
    governanceResolutions: governanceDetails.GOVERNANCE_RESOLUTIONS,
    governanceMinutes: governanceDetails.GOVERNANCE_MINUTES,
    governanceMinutesAiSummaries: governanceDetails.GOVERNANCE_MINUTES_AI_SUMMARIES,
    policies: policies.POLICIES,
    policyVersions: policies.POLICY_VERSIONS,
    policyAcknowledgements: policies.POLICY_ACKNOWLEDGEMENTS,
    researchProjects: research.RESEARCH_PROJECTS,
    researchGrants: research.RESEARCH_GRANTS,
    researchBudgetLines: research.RESEARCH_BUDGET_LINES,
    researchPublications: researchDetails.RESEARCH_PUBLICATIONS,
    researchEthicsApprovals: researchDetails.RESEARCH_ETHICS_APPROVALS,
    accreditationFrameworks: accreditation.ACCREDITATION_FRAMEWORKS,
    accreditationCriteria: accreditation.ACCREDITATION_CRITERIA,
    accreditationEvidenceLinks: accreditationDetails.ACCREDITATION_EVIDENCE_LINKS,
    accreditationSelfStudyReports: accreditationDetails.ACCREDITATION_SELF_STUDY_REPORTS,
  };
}
