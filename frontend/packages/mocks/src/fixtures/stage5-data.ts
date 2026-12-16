import * as appraisal from "./appraisal";
import * as appraisalDetails from "./appraisal-2";
import * as attendance from "./staff-attendance";
import * as cover from "./cover";
import * as facilities from "./facilities";
import * as facilitiesDetails from "./facilities-2";
import * as hr from "./hr";
import * as inventory from "./inventory";
import * as inventoryAudits from "./inventory-audits";
import * as labs from "./lab-safety";
import * as labsDetails from "./lab-safety-2";
import * as payroll from "./payroll";
import * as payrollOutputs from "./payroll-outputs";
import * as procurement from "./procurement";
import * as procurementDetails from "./procurement-2";
import * as procurementOrders from "./procurement-orders";
import * as recruitment from "./recruitment";
import * as recruitmentDetails from "./recruitment-2";
import * as serviceDesk from "./service-desk";
import * as serviceDeskDetails from "./service-desk-2";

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
  };
}
