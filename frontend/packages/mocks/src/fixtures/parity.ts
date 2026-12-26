import * as C from "@nexus/contracts";
import type { z } from "zod";
import { BED_ALLOCATIONS, HOSTEL_BLOCKS, HOSTEL_ROOMS } from "./hostel";
import {
  ALLOCATION_SUGGESTIONS,
  MESS_SUBSCRIPTIONS,
  OUT_PASSES,
  ROLL_CALL_MARKS,
  ROLL_CALLS,
} from "./hostel-2";
import { CAMPUS_EVENTS, CLUB_MEMBERSHIPS, CLUBS } from "./activities";
import { EVENT_PLAN_DRAFTS, EVENT_REGISTRATIONS, HOUSE_POINTS, HOUSES } from "./activities-2";
import { MATCH_CONTRIBUTIONS, SPORT_FIXTURES, SPORT_TEAMS } from "./sports";
import { FITNESS_RECORDS, TRAINING_ATTENDANCE, TRAINING_SESSIONS } from "./sports-2";
import { RISK_ASSESSMENTS, TRIP_AI_DRAFTS, TRIP_VERSIONS, TRIPS } from "./trips";
import { TRIP_CONSENTS, TRIP_PAYMENTS, TRIP_ROLL_CALLS } from "./trips-2";
import {
  PLACEMENT_APPLICATIONS,
  PLACEMENT_DRIVES,
  PLACEMENT_OFFERS,
  RECRUITERS,
} from "./placement";
import { GUIDANCE_SESSIONS, JOB_MATCHES, RESUME_REVIEWS } from "./placement-2";
import { INTERNSHIPS, LOGBOOK_ENTRIES } from "./internships";
import { EMPLOYER_REVIEWS, LOGBOOK_SUMMARIES } from "./internships-2";
import { EXCHANGE_AGREEMENTS, INTERNATIONAL_PROFILES, VISA_RECORDS } from "./international";
import { CREDIT_TRANSFERS, EXCHANGE_ENROLMENTS, MOBILITY_CHECKLISTS } from "./international-2";
import { ALUMNI, ALUMNI_EVENTS, ENDOWMENT_FUNDS } from "./alumni";
import { APPEAL_DRAFTS, CAMPAIGNS, DONATIONS, DONOR_SEGMENTS } from "./alumni-2";
import { AI_CREDITS, AI_SETTINGS, ASSIST_ANSWERS } from "./ai";
import { AUDIT_EVENTS } from "./audit";
import { ACADEMIC_CALENDARS } from "./calendars";
import { COMPLIANCE_PACKS, CONSENTS, DATA_SUBJECT_REQUESTS } from "./compliance";
import { SESSIONS, SSO_PROVIDERS, USERS } from "./identity";
import {
  NOTIFICATION_DELIVERIES,
  NOTIFICATION_PREFERENCES,
  NOTIFICATION_TEMPLATES,
} from "./notifications";
import { PEOPLE } from "./people";
import { STAGE7_CONTRACTS } from "./parity-stage7";
import { ENTITLEMENTS, PLANS, USAGE_METERS } from "./plans";
import { INSTITUTION_TYPE_PROFILES } from "./profiles";
import { PERMISSIONS, ROLE_ASSIGNMENTS, ROLES } from "./rbac";
import { ROLE_PROFILES } from "./role-profiles";
import { FONTS, TEXT_OVERRIDE_REVISIONS, TEXT_OVERRIDES, THEMES } from "./studio";
import { DEVICE_SYNCS, SYNC_CONFLICTS } from "./sync";
import { CAMPUSES, GROUPS, INSTITUTIONS } from "./tenants";
import { INSTALLS } from "./install";
import { ACCESS_GRANTS, ACCESS_REQUESTS, BREAK_GLASS_NOTICES, KEY_STATUSES } from "./vault";
import * as F from "./index";
import { stage6Fixtures } from "./stage6-data";

const stage6 = stage6Fixtures();
const TRIP_REFUND = {
  id: "trip-refund-sample",
  tenantId: "ten-sample",
  tripId: "trip-sample",
  tripPaymentId: "trip-payment-sample",
  learnerId: "learner-sample",
  amount: 100,
  currency: "INR",
  walletEntryId: "wallet-entry-sample",
  recordedByStaffProfileId: "staff-sample",
  at: "2026-12-22T06:00:00Z",
};

const DOMAIN_EVENT = {
  eventId: "evt-0001",
  tenantId: "ten-ls",
  moduleId: "M02",
  eventType: "m02.user.invited",
  occurredAt: "2026-09-01T08:00:00Z",
  actorId: "usr-ls-priya",
  correlationId: "corr-0001",
  schemaVersion: 1,
  payload: { userId: "usr-ls-new" },
};
const API_ERROR = {
  error: {
    code: "not_found",
    message: "Not found.",
    details: [{ path: "id", message: "Unknown id" }],
  },
};

/**
 * Contracts the backend serves, with demo rows as valid samples (NEX-059). The backend test maps each name to its
 * Pydantic model; `docs/CONTRACTS.md` names the rest "frontend only".
 */
const CONTRACTS: readonly (readonly [string, z.ZodType, readonly unknown[]])[] = [
  ["ApiError", C.ApiErrorSchema, [API_ERROR]],
  ["DomainEvent", C.DomainEventSchema, [DOMAIN_EVENT]],
  ["LocaleSettings", C.LocaleSettingsSchema, INSTITUTIONS.map((i) => i.locale)],
  ["Group", C.GroupSchema, GROUPS],
  ["Institution", C.InstitutionSchema, INSTITUTIONS],
  ["Campus", C.CampusSchema, CAMPUSES],
  ["InstitutionTypeProfile", C.InstitutionTypeProfileSchema, INSTITUTION_TYPE_PROFILES],
  ["AcademicCalendar", C.AcademicCalendarSchema, ACADEMIC_CALENDARS],
  ["Person", C.PersonSchema, PEOPLE],
  ["RoleProfile", C.RoleProfileSchema, ROLE_PROFILES],
  ["User", C.UserSchema, USERS],
  ["InvitedUser", C.InvitedUserSchema, USERS.map((row) => ({ ...row, invitationSent: true }))],
  ["Session", C.SessionSchema, SESSIONS],
  ["SsoProvider", C.SsoProviderSchema, SSO_PROVIDERS],
  ["Permission", C.PermissionSchema, PERMISSIONS],
  ["Role", C.RoleSchema, ROLES],
  ["RoleAssignment", C.RoleAssignmentSchema, ROLE_ASSIGNMENTS],
  ["Theme", C.ThemeSchema, THEMES],
  ["Font", C.FontSchema, FONTS],
  ["TextOverride", C.TextOverrideSchema, TEXT_OVERRIDES],
  ["TextOverrideRevision", C.TextOverrideRevisionSchema, TEXT_OVERRIDE_REVISIONS],
  ["Plan", C.PlanSchema, PLANS],
  ["Entitlement", C.EntitlementSchema, ENTITLEMENTS],
  ["UsageMeter", C.UsageMeterSchema, USAGE_METERS],
  ["AuditEvent", C.AuditEventSchema, AUDIT_EVENTS],
  ["Consent", C.ConsentSchema, CONSENTS],
  ["DataSubjectRequest", C.DataSubjectRequestSchema, DATA_SUBJECT_REQUESTS],
  ["CompliancePack", C.CompliancePackSchema, COMPLIANCE_PACKS],
  ["NotificationTemplate", C.NotificationTemplateSchema, NOTIFICATION_TEMPLATES],
  ["NotificationDelivery", C.NotificationDeliverySchema, NOTIFICATION_DELIVERIES],
  ["NotificationPreference", C.NotificationPreferenceSchema, NOTIFICATION_PREFERENCES],
  ["DeviceSync", C.DeviceSyncSchema, DEVICE_SYNCS],
  ["SyncConflict", C.SyncConflictSchema, SYNC_CONFLICTS],
  ["AiSettings", C.AiSettingsSchema, AI_SETTINGS],
  ["AiCredit", C.AiCreditSchema, AI_CREDITS],
  ["AssistAnswer", C.AssistAnswerSchema, ASSIST_ANSWERS],
  ["KeyStatus", C.KeyStatusSchema, KEY_STATUSES],
  ["AccessRequest", C.AccessRequestSchema, ACCESS_REQUESTS],
  ["AccessGrant", C.AccessGrantSchema, ACCESS_GRANTS],
  ["BreakGlassNotice", C.BreakGlassNoticeSchema, BREAK_GLASS_NOTICES],
  [
    "DiagnosticBundle",
    C.DiagnosticBundleSchema,
    Object.values(INSTALLS).flatMap((i) => i.diagnostics),
  ],
  [
    "DiagnosticContent",
    C.DiagnosticContentSchema,
    Object.values(INSTALLS).flatMap((i) =>
      Object.entries(i.diagnosticContent).map(([id, content]) => ({ id, content })),
    ),
  ],
  // Stage 3 (NEX-196): every contract the backend serves, with its demo rows.
  ["CustomFieldDefinition", C.CustomFieldDefinitionSchema, F.CUSTOM_FIELD_DEFINITIONS],
  ["FormDefinition", C.FormDefinitionSchema, F.FORM_DEFINITIONS],
  ["WorkflowDefinition", C.WorkflowDefinitionSchema, F.WORKFLOW_DEFINITIONS],
  ["NumberingFormat", C.NumberingFormatSchema, F.NUMBERING_FORMATS],
  ["Program", C.ProgramSchema, F.PROGRAMS],
  ["YearLevel", C.YearLevelSchema, F.YEAR_LEVELS],
  ["ClassGroup", C.ClassGroupSchema, F.CLASS_GROUPS],
  ["Subject", C.SubjectSchema, F.SUBJECTS],
  ["SubjectOffering", C.SubjectOfferingSchema, F.SUBJECT_OFFERINGS],
  ["Learner", C.LearnerSchema, F.LEARNERS],
  ["Enrolment", C.EnrolmentSchema, F.ENROLMENTS],
  ["LearnerDocument", C.LearnerDocumentSchema, F.LEARNER_DOCUMENTS],
  ["Household", C.HouseholdSchema, F.HOUSEHOLDS],
  ["GuardianRelationshipView", C.GuardianRelationshipViewSchema, F.GUARDIAN_RELATIONSHIPS],
  ["AuthorisedPickup", C.AuthorisedPickupSchema, F.AUTHORISED_PICKUPS],
  ["Enquiry", C.EnquirySchema, F.ENQUIRIES],
  ["Application", C.ApplicationSchema, F.APPLICATIONS],
  ["AdmissionOffer", C.AdmissionOfferSchema, F.ADMISSION_OFFERS],
  ["WaitlistEntry", C.WaitlistEntrySchema, F.WAITLIST_ENTRIES],
  [
    "EnquiryFormSummary",
    C.EnquiryFormSummarySchema,
    F.PUBLIC_ENQUIRY_FORMS.map((form) => ({
      id: form.id,
      tenantId: form.tenantId,
      institutionId: form.institutionId,
      institutionName:
        INSTITUTIONS.find((row) => row.id === form.institutionId)?.name ?? "Institution",
    })),
  ],
  [
    "PublicEnquiryForm",
    C.PublicEnquiryFormSchema,
    [
      {
        id: "pef-sample0000001",
        institutionName: "Little Steps",
        institutionType: "ey",
        defaultLocale: "en-IN",
        supportedLocales: ["en-IN", "hi-IN"],
        programs: [{ id: "prg-1", name: "Nursery" }],
        campuses: [],
      },
    ],
  ],
  ["ImportJob", C.ImportJobSchema, F.IMPORT_JOBS],
  ["ColumnMapping", C.ColumnMappingSchema, F.COLUMN_MAPPINGS],
  ["ImportRowIssue", C.ImportRowIssueSchema, Object.values(F.IMPORT_ROW_ISSUES).flat()],
  ["Room", C.RoomSchema, F.ROOMS],
  ["BellSchedule", C.BellScheduleSchema, F.BELL_SCHEDULES],
  ["TimetableSlot", C.TimetableSlotSchema, F.TIMETABLE_SLOTS],
  [
    "TeacherLoad",
    C.TeacherLoadSchema,
    [
      {
        staffProfileId: "rp-1",
        academicYearId: "cal-1",
        periodId: null,
        weeklyPeriods: 3,
        weeklyMinutes: 135,
        maxWeeklyPeriods: null,
        overloaded: false,
      },
    ],
  ],
  ["AttendanceSession", C.AttendanceSessionSchema, F.ATTENDANCE_SESSIONS],
  ["AttendanceMark", C.AttendanceMarkSchema, F.ATTENDANCE_MARKS],
  [
    "AttendanceRosterEntry",
    C.AttendanceRosterEntrySchema,
    F.ENROLMENTS.map((row) => ({ learnerId: row.learnerId, rollNumber: row.rollNumber })),
  ],
  [
    "AttendancePaper",
    C.AttendancePaperSchema,
    [
      {
        className: "Year 1",
        openSessions: 0,
        sessions: [{ id: "ats-1", date: "2026-06-02", start: null }],
        rows: [
          {
            learnerId: "lrn-1",
            name: "Example Learner",
            learnerNumber: "L-1",
            rollNumber: null,
            statuses: ["late"],
            attended: 1,
            counted: 1,
          },
        ],
      },
    ],
  ],
  ["LeaveRequest", C.LeaveRequestSchema, F.LEAVE_REQUESTS],
  ["FeeHead", C.FeeHeadSchema, F.FEE_HEADS],
  [
    "FeeInvoiceRun",
    C.FeeInvoiceRunSchema,
    [
      {
        currency: "INR",
        issuedOn: "2026-06-02",
        dueOn: "2026-06-10",
        rows: [
          {
            learnerId: "lrn-1",
            learnerNumber: "L-1",
            lines: F.FEE_INVOICES[0]!.lines,
            total: F.FEE_INVOICES[0]!.total,
            billed: false,
          },
        ],
      },
    ],
  ],
  [
    "FeeReceipt",
    C.FeeReceiptSchema,
    [
      {
        payment: F.FEE_PAYMENTS[0]!,
        institutionName: "Example School",
        lines: [
          {
            invoiceNumber: "INV-000001",
            learnerNumber: "L-1",
            learnerName: "Example Learner",
            amount: 500,
          },
          { invoiceNumber: "INV-000002", learnerNumber: "L-2", learnerName: null, amount: null },
        ],
        refunded: 0,
      },
    ],
  ],
  ["FeePlan", C.FeePlanSchema, F.FEE_PLANS],
  ["Concession", C.ConcessionSchema, F.CONCESSIONS],
  ["FeeInvoice", C.FeeInvoiceSchema, F.FEE_INVOICES],
  ["FeePayment", C.FeePaymentSchema, F.FEE_PAYMENTS],
  ["FeeRefund", C.FeeRefundSchema, F.FEE_REFUNDS],
  ["LedgerAccount", C.LedgerAccountSchema, F.LEDGER_ACCOUNTS],
  ["JournalEntry", C.JournalEntrySchema, F.JOURNAL_ENTRIES],
  [
    "WeightsPreview",
    C.WeightsPreviewSchema,
    [
      {
        rows: [
          {
            learnerId: "lrn-1",
            rollNumber: "2",
            before: { percent: 33.33, grade: "B", incomplete: false },
            after: { percent: null, grade: null, incomplete: true },
          },
        ],
        changed: 1,
      },
    ],
  ],
  [
    "GradebookPaper",
    C.GradebookPaperSchema,
    [
      {
        className: "Ten A",
        openAssessments: 1,
        assessments: [
          { id: "asm-1", name: "Unit 1", maxMarks: 20.5, weightPercent: 40, dueOn: null },
        ],
        subjects: [{ subjectOfferingId: "sof-1", name: "Science" }],
        rows: [
          {
            learnerId: "lrn-1",
            name: "Meena",
            learnerNumber: "N1",
            rollNumber: null,
            cells: [{ state: "marked", marks: 0 }],
            results: [{ percent: 0, grade: "B", incomplete: false }],
          },
        ],
      },
    ],
  ],
  [
    "ReportCardCheck",
    C.ReportCardCheckSchema,
    [
      {
        openAssessments: 1,
        rows: [
          {
            learnerId: "lrn-1",
            state: "replace",
            changes: [
              {
                subjectId: "sub-1",
                before: { grade: "A", marksPercent: 91.5 },
                after: { grade: "B", marksPercent: null },
              },
              { subjectId: "sub-2", before: null, after: { grade: "A", marksPercent: 90 } },
            ],
          },
          { learnerId: "lrn-2", state: "waiting", changes: [] },
        ],
      },
    ],
  ],
  [
    "ReportCardPrint",
    C.ReportCardPrintSchema,
    [
      {
        cards: [
          {
            id: "rpc-1",
            learnerName: "Meena",
            learnerNumber: "N1",
            className: null,
            academicYear: "2026-27",
            periodName: "Term 1",
            status: "published",
            publishedAt: "2026-10-01T09:00:00Z",
            lines: [{ subjectName: "Science", grade: "A", marksPercent: 91.5, remark: null }],
            overallRemark: null,
          },
        ],
      },
    ],
  ],
  [
    "ExamCheck",
    C.ExamCheckSchema,
    [
      {
        papers: [
          { examPaperId: "exp-1", lateEnd: "11:30", problems: ["rooms", "learnerClash"] },
          { examPaperId: "exp-2", lateEnd: null, problems: [] },
        ],
      },
    ],
  ],
  [
    "ExamPrint",
    C.ExamPrintSchema,
    [
      {
        examName: "Half-yearly",
        papers: [
          {
            id: "exp-1",
            subjectName: "Science",
            className: "Ten A",
            date: "2026-09-07",
            start: "09:00",
            end: "11:00",
          },
        ],
        rows: [
          {
            learnerId: "lrn-1",
            name: "Meena",
            learnerNumber: "N1",
            ticketNumber: null,
            seats: [{ examPaperId: "exp-1", roomName: "Hall", seatLabel: null }],
          },
        ],
      },
    ],
  ],
  [
    "ImportComparison",
    C.ImportComparisonSchema,
    [
      {
        academicYearId: "cal-1",
        balancesShown: true,
        classes: [
          {
            classGroupId: "cg-1",
            code: "A",
            name: "Class A",
            learners: 2,
            balances: [{ currency: "INR", amount: 500 }],
          },
          { classGroupId: null, code: null, name: null, learners: 1, balances: [] },
        ],
      },
    ],
  ],
  [
    "FinancialYear",
    C.FinancialYearSchema,
    [
      {
        id: "fyr-1",
        tenantId: "ten-1",
        institutionId: "ins-1",
        name: "2026-27",
        startsOn: "2026-04-01",
        endsOn: "2027-03-31",
        status: "open",
        openingCurrencies: ["INR"],
        closedAt: null,
        createdAt: "2026-04-01T00:00:00Z",
        updatedAt: "2026-04-01T00:00:00Z",
      },
    ],
  ],
  [
    "FinancialYearClosing",
    C.FinancialYearClosingSchema,
    [
      {
        entryCount: 2,
        ended: true,
        earlierYearOpen: false,
        nextYearId: null,
        unsettled: { invoices: 1, refunds: 0 },
        currencies: [
          {
            currency: "INR",
            debit: 500,
            credit: 500,
            income: 500,
            expense: 0,
            result: 500,
            accounts: [{ accountId: "acc-1", balance: -500 }],
            nextYearHasOpening: false,
          },
        ],
      },
    ],
  ],
  ["Budget", C.BudgetSchema, F.BUDGETS],
  ["GradingScheme", C.GradingSchemeSchema, F.GRADING_SCHEMES],
  ["Rubric", C.RubricSchema, F.RUBRICS],
  ["Assessment", C.AssessmentSchema, F.ASSESSMENTS],
  ["MarkEntry", C.MarkEntrySchema, F.MARK_ENTRIES],
  ["Exam", C.ExamSchema, F.EXAMS],
  ["ExamPaper", C.ExamPaperSchema, F.EXAM_PAPERS],
  ["SeatAssignment", C.SeatAssignmentSchema, F.SEAT_ASSIGNMENTS],
  ["HallTicket", C.HallTicketSchema, F.HALL_TICKETS],
  ["RevaluationRequest", C.RevaluationRequestSchema, F.REVALUATION_REQUESTS],
  ["ReportCard", C.ReportCardSchema, F.REPORT_CARDS],
  ["IssuedDocument", C.IssuedDocumentSchema, F.ISSUED_DOCUMENTS],
  [
    "DocumentPrint",
    C.DocumentPrintSchema,
    [
      {
        id: "doc-1",
        kind: "fee",
        number: "CERT-2026-00001",
        issuedOn: "2026-12-25",
        verificationCode: "ABCDEF234567",
        content: {
          institutionName: "Little Steps",
          campusName: null,
          address: ["12 Park Street", "Pune 411001"],
          learnerName: "Kavya Mehta",
          learnerNumber: "LS-2026-0001",
          className: "Seedlings Room",
          academicYear: "2026-27",
          admittedOn: "2026-04-01",
          leftOn: null,
          dateOfBirth: null,
          purpose: "Bank",
          conduct: null,
          reason: null,
          paid: [{ currency: "INR", amount: 125000 }],
        },
      },
    ],
  ],
  [
    "IdCardPrint",
    C.IdCardPrintSchema,
    [
      {
        cards: [
          {
            id: "lrn-1",
            name: "Kavya",
            number: "LS-2026-0001",
            detail: "Seedlings Room",
            institutionName: "Little Steps",
            campusName: null,
            validUntil: "2027-03-31",
          },
        ],
      },
    ],
  ],
  ["IssuedDocumentRead", C.IssuedDocumentReadSchema, F.ISSUED_DOCUMENTS],
  ["MessageThread", C.MessageThreadSchema, F.MESSAGE_THREADS],
  ["ThreadMessage", C.ThreadMessageSchema, F.THREAD_MESSAGES],
  ["Notice", C.NoticeSchema, F.NOTICES],
  ["MeetingSlot", C.MeetingSlotSchema, F.MEETING_SLOTS],
  ["MeetingBooking", C.MeetingBookingSchema, F.MEETING_BOOKINGS],
  [
    "RoleHome",
    C.RoleHomeSchema,
    [
      {
        role: "family",
        personId: "per-1",
        learnerIds: ["lrn-1"],
        cards: [
          {
            kind: "fees",
            titleKey: "m28.card.fees",
            moduleId: "M18",
            count: 1,
            severity: null,
            href: "/fees",
          },
        ],
        generatedAt: "2026-11-26T08:00:00Z",
      },
    ],
  ],
  [
    "Attention",
    C.AttentionSchema,
    [
      {
        entries: [
          {
            code: "registers",
            moduleId: "M17",
            count: 3,
            late: 2,
            oldestOn: "2026-11-24",
            urgency: "warning",
            href: "/attendance",
          },
        ],
        checked: ["registers", "marks"],
        generatedAt: "2026-11-26T08:00:00Z",
      },
    ],
  ],
  [
    "HomeFigures",
    C.HomeFiguresSchema,
    [
      {
        homes: [
          {
            home: "leader",
            figures: [
              {
                code: "attendance",
                moduleId: "M17",
                value: 91.5,
                unit: "percent",
                currency: null,
                previous: 90,
                on: "2026-11-25",
                missing: 2,
                href: "/attendance",
              },
            ],
            series: [
              {
                code: "feesMonths",
                moduleId: "M18",
                unit: "minor_units",
                currency: "INR",
                points: [{ on: "2026-11-01", value: 125000 }],
              },
            ],
          },
        ],
        generatedAt: "2026-11-26T08:00:00Z",
      },
    ],
  ],
  [
    "Kpi",
    C.KpiSchema,
    [
      {
        code: "collected",
        labelKey: "m28.kpi.collected",
        value: 1500,
        unit: "minor_units",
        currency: "INR",
        trend: null,
        asOf: "2026-11-26T08:00:00Z",
      },
    ],
  ],
  ["RolloverRun", C.RolloverRunSchema, F.ROLLOVER_RUNS],
  ["PromotionDecision", C.PromotionDecisionSchema, F.PROMOTION_DECISIONS],
  [
    "PromotionDecisionRead",
    C.PromotionDecisionReadSchema,
    F.PROMOTION_DECISIONS.map((row, i) => ({ ...row, learnerName: i === 0 ? null : "Learner" })),
  ],
  [
    "Rehearsal",
    C.RehearsalSchema,
    [
      {
        checks: [
          {
            key: "arrears",
            state: "attention",
            count: 1,
            classGroupIds: ["cg-1"],
            amounts: [{ currency: "INR", amount: 5 }],
          },
          { key: "hostel", state: "module_off", count: 0, classGroupIds: [], amounts: [] },
        ],
      },
    ],
  ],
  [
    "RunList",
    C.RunListSchema,
    [
      {
        rows: [
          {
            name: "Learner",
            learnerNumber: "L-1",
            fromClass: "A",
            toClass: null,
            action: "graduate",
          },
        ],
      },
    ],
  ],
  ["DecisionsChanged", C.DecisionsChangedSchema, [{ changed: 2 }]],
  [
    "RolloverClasses",
    C.RolloverClassesSchema,
    [
      {
        classes: [
          {
            classGroupId: "cg-1",
            name: "A",
            counts: { promote: 1, detain: 0, graduate: 0, transfer: 0, skip: 0 },
          },
        ],
        targets: [
          { classGroupId: "cg-2", name: "B", incoming: 1, enrolled: 0, capacity: 30 },
          { classGroupId: "cg-3", name: "C", incoming: 0, enrolled: 0, capacity: null },
        ],
        changedSince: 0,
      },
    ],
  ],
  // Stage 4 (NEX-299): M29–M38, M46, M91 contracts the backend serves, with demo rows.
  ["OutcomeFramework", C.OutcomeFrameworkSchema, F.OUTCOME_FRAMEWORKS],
  ["Outcome", C.OutcomeSchema, F.OUTCOMES],
  ["OutcomeMapping", C.OutcomeMappingSchema, F.OUTCOME_MAPPINGS],
  ["SyllabusUnit", C.SyllabusUnitSchema, F.SYLLABUS_UNITS],
  ["LessonPlan", C.LessonPlanSchema, F.LESSON_PLANS],
  ["CoverageEntry", C.CoverageEntrySchema, F.COVERAGE_ENTRIES],
  [
    "SyllabusCoverage",
    C.SyllabusCoverageSchema,
    [
      {
        subjectOfferingId: F.COVERAGE_ENTRIES[0]?.subjectOfferingId ?? "off-sample",
        topicsTotal: 2,
        topicsCovered: 1,
        percentBps: 5000,
      },
    ],
  ],
  ["CourseSpace", C.CourseSpaceSchema, F.COURSE_SPACES],
  ["CourseModule", C.CourseModuleSchema, F.COURSE_MODULES],
  ["CourseItem", C.CourseItemSchema, F.COURSE_ITEMS],
  ["CourseProgress", C.CourseProgressSchema, F.COURSE_PROGRESS],
  ["DiscussionThread", C.DiscussionThreadSchema, F.DISCUSSION_THREADS],
  ["DiscussionPost", C.DiscussionPostSchema, F.DISCUSSION_POSTS],
  ["ContentAsset", C.ContentAssetSchema, F.CONTENT_ASSETS],
  ["ContentItem", C.ContentItemSchema, F.CONTENT_ITEMS],
  ["ContentAttempt", C.ContentAttemptSchema, F.CONTENT_ATTEMPTS],
  ["Assignment", C.AssignmentSchema, F.ASSIGNMENTS],
  ["AssignmentSubmission", C.AssignmentSubmissionSchema, F.ASSIGNMENT_SUBMISSIONS],
  ["SubmissionFeedback", C.SubmissionFeedbackSchema, F.SUBMISSION_FEEDBACK],
  ["AiMarkingSuggestion", C.AiMarkingSuggestionSchema, F.AI_MARKING_SUGGESTIONS],
  ["PeerReview", C.PeerReviewSchema, F.PEER_REVIEWS],
  ["OriginalitySignal", C.OriginalitySignalSchema, F.ORIGINALITY_SIGNALS],
  ["QuestionBank", C.QuestionBankSchema, F.QUESTION_BANKS],
  ["QuestionItem", C.QuestionItemSchema, F.QUESTION_ITEMS],
  [
    "QuestionDelivery",
    C.QuestionDeliverySchema,
    F.QUESTION_ITEMS.slice(0, 3).map((item) => ({
      id: item.id,
      kind: item.kind,
      stem: item.stem,
      language: item.language,
      options: item.options.map(({ id, text }) => ({ id, text })),
      maxPoints: item.maxPoints,
      negativePoints: item.negativePoints,
    })),
  ],
  ["OnlineTest", C.OnlineTestSchema, F.ONLINE_TESTS],
  ["TestAttempt", C.TestAttemptSchema, F.TEST_ATTEMPTS],
  ["TestResponse", C.TestResponseSchema, F.TEST_RESPONSES],
  [
    "AttemptDelivery",
    C.AttemptDeliverySchema,
    [
      {
        attempt: F.TEST_ATTEMPTS[0],
        deadlineAt: "2026-09-16T09:50:00Z",
        sections: [
          {
            id: "sec-sample",
            title: "Core Fractions",
            items: F.QUESTION_ITEMS.slice(0, 1).map((item) => ({
              id: item.id,
              kind: item.kind,
              stem: item.stem,
              language: item.language,
              options: item.options.map(({ id, text }) => ({ id, text })),
              maxPoints: item.maxPoints,
              negativePoints: item.negativePoints,
            })),
          },
        ],
        answers: F.TEST_RESPONSES.slice(0, 1),
      },
    ],
  ],
  ["ItemStatistic", C.ItemStatisticSchema, F.ITEM_STATISTICS],
  ["ProctoringSettings", C.ProctoringSettingsSchema, F.PROCTORING_SETTINGS],
  ["ProctoringSession", C.ProctoringSessionSchema, F.PROCTORING_SESSIONS],
  ["RecordingSegment", C.RecordingSegmentSchema, F.RECORDING_SEGMENTS],
  ["ProctoringFlag", C.ProctoringFlagSchema, F.PROCTORING_FLAGS],
  ["MasteryRecord", C.MasteryRecordSchema, F.MASTERY_RECORDS],
  ["LearningPath", C.LearningPathSchema, F.LEARNING_PATHS],
  ["TutorSettings", C.TutorSettingsSchema, F.TUTOR_SETTINGS],
  ["TutorSession", C.TutorSessionSchema, F.TUTOR_SESSIONS],
  [
    "TutorMessage",
    C.TutorMessageSchema,
    [
      ...F.TUTOR_MESSAGES.filter((m) => m.role === "tutor").slice(0, 2),
      ...F.TUTOR_MESSAGES.filter((m) => m.role === "learner").slice(0, 1),
    ],
  ],
  ["LiveSession", C.LiveSessionSchema, F.LIVE_SESSIONS],
  ["LiveJoin", C.LiveJoinSchema, F.LIVE_JOINS],
  ["LiveRecording", C.LiveRecordingSchema, F.LIVE_RECORDINGS],
  ["LiveSummary", C.LiveSummarySchema, F.LIVE_SUMMARIES],
  ["DiaryEntry", C.DiaryEntrySchema, F.DIARY_ENTRIES],
  ["Observation", C.ObservationSchema, F.OBSERVATIONS],
  ["MilestoneProgress", C.MilestoneProgressSchema, F.MILESTONE_PROGRESS],
  ["PickupCheck", C.PickupCheckSchema, F.PICKUP_CHECKS],
  ["RatioSnapshot", C.RatioSnapshotSchema, F.RATIO_SNAPSHOTS],
  ["DaySummary", C.DaySummarySchema, F.DAY_SUMMARIES],
  ["SupportPlan", C.SupportPlanSchema, F.SUPPORT_PLANS],
  ["SupportGoal", C.SupportGoalSchema, F.SUPPORT_GOALS],
  ["Accommodation", C.AccommodationSchema, F.ACCOMMODATIONS],
  ["SupportSession", C.SupportSessionSchema, F.SUPPORT_SESSIONS],
  ["GoalProgress", C.GoalProgressSchema, F.GOAL_PROGRESS],
  ["EngagementSnapshot", C.EngagementSnapshotSchema, F.ENGAGEMENT_SNAPSHOTS],
  ["RiskScore", C.RiskScoreSchema, F.RISK_SCORES],
  ["Intervention", C.InterventionSchema, F.INTERVENTIONS],
  ["LearnerMediaConsent", C.LearnerMediaConsentSchema, F.LEARNER_MEDIA_CONSENTS],
  ["MediaItem", C.MediaItemSchema, F.MEDIA_ITEMS],
  ["Portfolio", C.PortfolioSchema, F.PORTFOLIOS],
  ["PortfolioEntry", C.PortfolioEntrySchema, F.PORTFOLIO_ENTRIES],
  ["PortfolioExport", C.PortfolioExportSchema, F.PORTFOLIO_EXPORTS],
  // NEX-326: M39–M45 contracts the backend serves, with demo rows.
  ["CatalogueRecord", C.CatalogueRecordSchema, F.CATALOGUE_RECORDS],
  ["LibraryCopy", C.LibraryCopySchema, F.LIBRARY_COPIES],
  ["Loan", C.LoanSchema, F.LIBRARY_LOANS],
  ["Hold", C.HoldSchema, F.LIBRARY_HOLDS],
  ["LibraryFine", C.LibraryFineSchema, F.LIBRARY_FINES],
  ["ReadingRecommendation", C.ReadingRecommendationSchema, F.READING_RECOMMENDATIONS],
  ["TestSeries", C.TestSeriesSchema, F.TEST_SERIES_ROWS],
  ["TestRank", C.TestRankSchema, F.TEST_RANKS],
  ["Doubt", C.DoubtSchema, F.DOUBTS],
  ["DoubtAnswer", C.DoubtAnswerSchema, F.DOUBT_ANSWERS],
  ["WeakTopicPlan", C.WeakTopicPlanSchema, F.WEAK_TOPIC_PLANS],
  ["ParentReport", C.ParentReportSchema, F.PARENT_REPORTS],
  ["CatalogueCourse", C.CatalogueCourseSchema, F.CATALOGUE_COURSES],
  ["SessionPack", C.SessionPackSchema, F.SESSION_PACKS],
  ["PackPurchase", C.PackPurchaseSchema, F.PACK_PURCHASES],
  ["ClassSession", C.ClassSessionSchema, F.CLASS_SESSIONS],
  ["SessionBooking", C.SessionBookingSchema, F.SESSION_BOOKINGS],
  ["LevelExam", C.LevelExamSchema, F.LEVEL_EXAMS],
  ["PracticeFeedback", C.PracticeFeedbackSchema, F.PRACTICE_FEEDBACK],
  ["ProgramRequirement", C.ProgramRequirementSchema, F.PROGRAM_REQUIREMENTS],
  ["RegistrationWindow", C.RegistrationWindowSchema, F.REGISTRATION_WINDOWS],
  ["ElectiveRegistration", C.ElectiveRegistrationSchema, F.ELECTIVE_REGISTRATIONS],
  ["DegreeAudit", C.DegreeAuditSchema, F.DEGREE_AUDITS],
  ["Thesis", C.ThesisSchema, F.THESES],
  ["PathAdvice", C.PathAdviceSchema, F.PATH_ADVICE],
  ["StoreProduct", C.StoreProductSchema, F.STORE_PRODUCTS],
  ["Coupon", C.CouponSchema, F.COUPONS],
  ["StoreOrder", C.StoreOrderSchema, F.STORE_ORDERS],
  ["StoreSubscription", C.StoreSubscriptionSchema, F.STORE_SUBSCRIPTIONS],
  ["Affiliate", C.AffiliateSchema, F.AFFILIATES],
  ["AffiliateConversion", C.AffiliateConversionSchema, F.AFFILIATE_CONVERSIONS],
  ["Survey", C.SurveySchema, F.SURVEYS],
  ["SurveyResponse", C.SurveyResponseSchema, F.SURVEY_RESPONSES],
  [
    "SurveysAnswered",
    C.SurveysAnsweredSchema,
    [{ surveyIds: F.SURVEYS.slice(0, 2).map((s) => s.id) }],
  ],
  ["QuestionResult", C.QuestionResultSchema, F.QUESTION_RESULTS],
  ["ThemeSummary", C.ThemeSummarySchema, F.THEME_SUMMARIES],
  ["CredentialTemplate", C.CredentialTemplateSchema, F.CREDENTIAL_TEMPLATES],
  ["IssuedCredential", C.IssuedCredentialSchema, F.ISSUED_CREDENTIALS],
  [
    "HiddenCredentials",
    C.HiddenCredentialsSchema,
    [{ credentialIds: [...F.HIDDEN_CREDENTIAL_IDS] }],
  ],
  ["CredentialVerification", C.CredentialVerificationSchema, F.CREDENTIAL_VERIFICATIONS], // Stage 5 (NEX-491): M47–M51 contracts the backend serves, with demo rows.
  ["Position", C.PositionSchema, F.POSITIONS],
  ["StaffEmployment", C.StaffEmploymentSchema, F.STAFF_EMPLOYMENTS],
  ["OnboardingTask", C.OnboardingTaskSchema, F.ONBOARDING_TASKS],
  ["JobPost", C.JobPostSchema, F.JOB_POSTS],
  ["Applicant", C.ApplicantSchema, F.APPLICANTS],
  ["CvScreeningSuggestion", C.CvScreeningSuggestionSchema, F.CV_SCREENING_SUGGESTIONS],
  ["Interview", C.InterviewSchema, F.INTERVIEWS],
  ["Offer", C.OfferSchema, F.OFFERS],
  ["PayrollRulePack", C.PayrollRulePackSchema, F.PAYROLL_RULE_PACKS],
  ["SalaryStructure", C.SalaryStructureSchema, F.SALARY_STRUCTURES],
  ["PayRun", C.PayRunSchema, F.PAY_RUNS],
  ["Payslip", C.PayslipSchema, F.PAYSLIPS],
  ["StatutoryFiling", C.StatutoryFilingSchema, F.STATUTORY_FILINGS],
  ["BankPaymentFile", C.BankPaymentFileSchema, F.BANK_PAYMENT_FILES],
  ["PayrollAnomalyFlag", C.PayrollAnomalyFlagSchema, F.PAYROLL_ANOMALY_FLAGS],
  [
    "FileLink",
    C.FileLinkSchema,
    [
      {
        url: "https://files.example.test/signed/payslip-sample",
        expiresAt: "2026-11-01T10:15:00Z",
      },
    ],
  ],
  ["Shift", C.ShiftSchema, F.SHIFTS],
  ["ShiftAssignment", C.ShiftAssignmentSchema, F.SHIFT_ASSIGNMENTS],
  ["StaffClockEvent", C.StaffClockEventSchema, F.STAFF_CLOCK_EVENTS],
  ["StaffAttendanceDay", C.StaffAttendanceDaySchema, F.STAFF_ATTENDANCE_DAYS],
  ["LeaveType", C.LeaveTypeSchema, F.LEAVE_TYPES],
  ["LeavePolicy", C.LeavePolicySchema, F.LEAVE_POLICIES],
  ["LeaveBalance", C.LeaveBalanceSchema, F.LEAVE_BALANCES],
  ["StaffLeaveRequest", C.StaffLeaveRequestSchema, F.STAFF_LEAVE_REQUESTS],
  ["AppraisalCycle", C.AppraisalCycleSchema, F.APPRAISAL_CYCLES],
  ["StaffGoal", C.StaffGoalSchema, F.STAFF_GOALS],
  ["StaffObservation", C.StaffObservationSchema, F.STAFF_OBSERVATIONS],
  ["AppraisalReview", C.AppraisalReviewSchema, F.APPRAISAL_REVIEWS],
  ["PdCourse", C.PdCourseSchema, F.PD_COURSES],
  ["StaffCertification", C.StaffCertificationSchema, F.STAFF_CERTIFICATIONS],
  ["AppraisalAiSuggestion", C.AppraisalAiSuggestionSchema, F.APPRAISAL_AI_SUGGESTIONS],
  ["CoverRequest", C.CoverRequestSchema, F.COVER_REQUESTS],
  ["CoverProposal", C.CoverProposalSchema, F.COVER_PROPOSALS],
  ["CoverAssignment", C.CoverAssignmentSchema, F.COVER_ASSIGNMENTS],
  ["CoverFairnessRule", C.CoverFairnessRuleSchema, F.COVER_FAIRNESS_RULES],
  ["CoverLoad", C.CoverLoadSchema, F.COVER_LOADS],
  // Stage 5 (NEX-492): M57–M59, M63, M71, M72, M87–M90 contracts the backend serves, with demo rows.
  ["InventoryStore", C.InventoryStoreSchema, F.INVENTORY_STORES],
  ["StockItem", C.StockItemSchema, F.STOCK_ITEMS],
  ["StockMovement", C.StockMovementSchema, F.STOCK_MOVEMENTS],
  ["StockLevel", C.StockLevelSchema, F.STOCK_LEVELS],
  ["Asset", C.AssetSchema, F.ASSETS],
  ["AssetDepreciation", C.AssetDepreciationSchema, F.ASSET_DEPRECIATIONS],
  ["StockCount", C.StockCountSchema, F.STOCK_COUNTS],
  ["StockCountLine", C.StockCountLineSchema, F.STOCK_COUNT_LINES],
  ["AssetAudit", C.AssetAuditSchema, F.ASSET_AUDITS],
  ["AssetAuditLine", C.AssetAuditLineSchema, F.ASSET_AUDIT_LINES],
  ["StockReorderSuggestion", C.StockReorderSuggestionSchema, F.STOCK_REORDER_SUGGESTIONS],
  ["Vendor", C.VendorSchema, F.VENDORS],
  ["PurchaseRequisition", C.PurchaseRequisitionSchema, F.PURCHASE_REQUISITIONS],
  ["VendorQuote", C.VendorQuoteSchema, F.VENDOR_QUOTES],
  [
    "ProcurementQuoteComparison",
    C.ProcurementQuoteComparisonSchema,
    F.PROCUREMENT_QUOTE_COMPARISONS,
  ],
  ["PurchaseOrder", C.PurchaseOrderSchema, F.PURCHASE_ORDERS],
  ["GoodsReceipt", C.GoodsReceiptSchema, F.GOODS_RECEIPTS],
  ["VendorInvoice", C.VendorInvoiceSchema, F.VENDOR_INVOICES],
  ["PurchaseThreeWayMatch", C.PurchaseThreeWayMatchSchema, F.PURCHASE_THREE_WAY_MATCHES],
  ["FacilityBooking", C.FacilityBookingSchema, F.FACILITY_BOOKINGS],
  ["MaintenanceTicket", C.MaintenanceTicketSchema, F.MAINTENANCE_TICKETS],
  ["MaintenancePlan", C.MaintenancePlanSchema, F.MAINTENANCE_PLANS],
  ["MaintenanceAiTriage", C.MaintenanceAiTriageSchema, F.MAINTENANCE_AI_TRIAGES],
  ["ServiceCatalogueItem", C.ServiceCatalogueItemSchema, F.SERVICE_CATALOGUE_ITEMS],
  ["ServiceRequest", C.ServiceRequestSchema, F.SERVICE_REQUESTS],
  ["ServiceRequestEvent", C.ServiceRequestEventSchema, F.SERVICE_REQUEST_EVENTS],
  ["ServiceDeskAiSuggestion", C.ServiceDeskAiSuggestionSchema, F.SERVICE_DESK_AI_SUGGESTIONS],
  ["ResearchProject", C.ResearchProjectSchema, F.RESEARCH_PROJECTS],
  ["ResearchGrant", C.ResearchGrantSchema, F.RESEARCH_GRANTS],
  ["ResearchBudgetLine", C.ResearchBudgetLineSchema, F.RESEARCH_BUDGET_LINES],
  ["ResearchPublication", C.ResearchPublicationSchema, F.RESEARCH_PUBLICATIONS],
  ["ResearchEthicsApproval", C.ResearchEthicsApprovalSchema, F.RESEARCH_ETHICS_APPROVALS],
  ["AccreditationFramework", C.AccreditationFrameworkSchema, F.ACCREDITATION_FRAMEWORKS],
  ["AccreditationCriterion", C.AccreditationCriterionSchema, F.ACCREDITATION_CRITERIA],
  ["AccreditationEvidenceLink", C.AccreditationEvidenceLinkSchema, F.ACCREDITATION_EVIDENCE_LINKS],
  [
    "AccreditationSelfStudyReport",
    C.AccreditationSelfStudyReportSchema,
    F.ACCREDITATION_SELF_STUDY_REPORTS,
  ],
  ["AidSponsor", C.AidSponsorSchema, F.AID_SPONSORS],
  ["AidProgramme", C.AidProgrammeSchema, F.AID_PROGRAMMES],
  ["AidApplication", C.AidApplicationSchema, F.AID_APPLICATIONS],
  ["AidMeansTest", C.AidMeansTestSchema, F.AID_MEANS_TESTS],
  ["AidAward", C.AidAwardSchema, F.AID_AWARDS],
  ["AidRenewalCheck", C.AidRenewalCheckSchema, F.AID_RENEWAL_CHECKS],
  ["AidDisbursement", C.AidDisbursementSchema, F.AID_DISBURSEMENTS],
  ["AidSponsorReport", C.AidSponsorReportSchema, F.AID_SPONSOR_REPORTS],
  ["AidEligibilityMatch", C.AidEligibilityMatchSchema, F.AID_ELIGIBILITY_MATCHES],
  ["StatutoryReturnPack", C.StatutoryReturnPackSchema, F.STATUTORY_RETURN_PACKS],
  ["StatutoryReturnRun", C.StatutoryReturnRunSchema, F.STATUTORY_RETURN_RUNS],
  ["StatutoryReturnIssue", C.StatutoryReturnIssueSchema, F.STATUTORY_RETURN_ISSUES],
  ["ArchiveRecord", C.ArchiveRecordSchema, F.ARCHIVE_RECORDS],
  ["ArchiveRecordVersion", C.ArchiveRecordVersionSchema, F.ARCHIVE_RECORD_VERSIONS],
  ["LabSafetyLogEntry", C.LabSafetyLogEntrySchema, F.LAB_SAFETY_LOG_ENTRIES],
  ["LabRiskCheck", C.LabRiskCheckSchema, F.LAB_RISK_CHECKS],
  ["EquipmentCalibration", C.EquipmentCalibrationSchema, F.EQUIPMENT_CALIBRATIONS],
  ["PracticalCompetency", C.PracticalCompetencySchema, F.PRACTICAL_COMPETENCIES],
  ["PracticalLogEntry", C.PracticalLogEntrySchema, F.PRACTICAL_LOG_ENTRIES],
  ["PracticalProgress", C.PracticalProgressSchema, F.PRACTICAL_PROGRESS],
  ["GovernanceBody", C.GovernanceBodySchema, F.GOVERNANCE_BODIES],
  ["GovernanceMeeting", C.GovernanceMeetingSchema, F.GOVERNANCE_MEETINGS],
  ["GovernanceResolution", C.GovernanceResolutionSchema, F.GOVERNANCE_RESOLUTIONS],
  ["GovernanceMinutes", C.GovernanceMinutesSchema, F.GOVERNANCE_MINUTES],
  [
    "GovernanceMinutesAiSummary",
    C.GovernanceMinutesAiSummarySchema,
    F.GOVERNANCE_MINUTES_AI_SUMMARIES,
  ],
  ["Policy", C.PolicySchema, F.POLICIES],
  ["PolicyVersion", C.PolicyVersionSchema, F.POLICY_VERSIONS],
  ["PolicyAcknowledgement", C.PolicyAcknowledgementSchema, F.POLICY_ACKNOWLEDGEMENTS],
  // Stage 6 part 1 (NEX-646)
  ["VisitorPass", C.VisitorPassSchema, stage6.visitorPasses],
  [
    "VisitorPhotoUpload",
    C.VisitorPhotoUploadSchema,
    [
      {
        fileId: "visitor-photo-sample",
        upload: {
          url: "https://files.example.test/uploads/sample",
          fields: { "Content-Type": "image/jpeg" },
          expiresAt: "2026-11-01T10:15:00Z",
        },
      },
    ],
  ],
  [
    "VisitorBadge",
    C.VisitorBadgeSchema,
    [
      {
        passId: "visitor-pass-sample",
        institutionName: "Sample College",
        campusName: "Main campus",
        visitorName: "Sample Visitor",
        organisation: null,
        kind: "guest",
        hostName: null,
        badgeNumber: "V-1",
        validUntil: "2026-11-01T12:00:00Z",
      },
    ],
  ],
  ["GateLogEntry", C.GateLogEntrySchema, stage6.gateLogEntries],
  ["GateRestriction", C.GateRestrictionSchema, stage6.gateRestrictions],
  ["EmergencyEvent", C.EmergencyEventSchema, stage6.emergencyEvents],
  ["EmergencyBroadcast", C.EmergencyBroadcastSchema, stage6.emergencyBroadcasts],
  ["MusterEntry", C.MusterEntrySchema, stage6.musterEntries],
  ["Reunification", C.ReunificationSchema, stage6.reunifications],
  ["CrisisLogEntry", C.CrisisLogEntrySchema, stage6.crisisLogEntries],
  ["EmergencyAiDraft", C.EmergencyAiDraftSchema, stage6.emergencyAiDrafts],
  ["ClinicVisit", C.ClinicVisitSchema, stage6.clinicVisits],
  ["Allergy", C.AllergySchema, stage6.allergies],
  ["Immunisation", C.ImmunisationSchema, stage6.immunisations],
  ["MedicationOrder", C.MedicationOrderSchema, stage6.medicationOrders],
  ["MedicationAdministration", C.MedicationAdministrationSchema, stage6.medicationAdministrations],
  ["HealthIncident", C.HealthIncidentSchema, stage6.healthIncidents],
  ["BehaviourPoint", C.BehaviourPointSchema, stage6.behaviourPoints],
  ["BehaviourIncident", C.BehaviourIncidentSchema, stage6.behaviourIncidents],
  ["CounsellingSession", C.CounsellingSessionSchema, stage6.counsellingSessions],
  ["SafeguardingCase", C.SafeguardingCaseSchema, stage6.safeguardingCases],
  [
    "SafeguardingChronologyEntry",
    C.SafeguardingChronologyEntrySchema,
    stage6.safeguardingChronology,
  ],
  ["RiskSignal", C.RiskSignalSchema, stage6.riskSignals],
  ["CampusCard", C.CampusCardSchema, stage6.campusCards],
  ["Wallet", C.WalletSchema, stage6.wallets],
  ["WalletEntry", C.WalletEntrySchema, stage6.walletEntries],
  ["TopUp", C.TopUpSchema, stage6.topUps],
  ["SpendingLimit", C.SpendingLimitSchema, stage6.spendingLimits],
  ["AccessTap", C.AccessTapSchema, stage6.accessTaps],
  ["MenuItem", C.MenuItemSchema, stage6.menuItems],
  ["DailyMenu", C.DailyMenuSchema, stage6.dailyMenus],
  ["MealPlan", C.MealPlanSchema, stage6.mealPlans],
  ["PreOrder", C.PreOrderSchema, stage6.preOrders],
  ["PosSale", C.PosSaleSchema, stage6.posSales],
  [
    "PosSaleRefund",
    C.PosSaleRefundSchema,
    [
      {
        id: "pos-sale-refund-sample",
        tenantId: "ten-sample",
        saleId: "pos-sale-sample",
        kind: "refund",
        lines: [{ itemId: "menu-item-sample", quantity: 1, unitPrice: 100 }],
        total: 100,
        currency: "INR",
        reason: "wrong_item",
        walletEntryId: null,
        recordedByStaffProfileId: "staff-sample",
        at: "2026-12-22T06:00:00Z",
      },
    ],
  ],
  ["DemandForecast", C.DemandForecastSchema, stage6.demandForecasts],
  ["ShopProduct", C.ShopProductSchema, stage6.shopProducts],
  ["ShopVariant", C.ShopVariantSchema, stage6.shopVariants],
  ["ShopOrder", C.ShopOrderSchema, stage6.shopOrders],
  ["ShopSale", C.ShopSaleSchema, stage6.shopSales],
  ["RestockSuggestion", C.RestockSuggestionSchema, stage6.restockSuggestions],
  ["TransportRoute", C.TransportRouteSchema, stage6.transportRoutes],
  ["Vehicle", C.VehicleSchema, stage6.vehicles],
  ["DriverAssignment", C.DriverAssignmentSchema, stage6.driverAssignments],
  ["StopAssignment", C.StopAssignmentSchema, stage6.stopAssignments],
  ["TransportTrip", C.TransportTripSchema, stage6.transportTrips],
  ["VehiclePosition", C.VehiclePositionSchema, stage6.vehiclePositions],
  ["BoardingScan", C.BoardingScanSchema, stage6.boardingScans],
  ["DelayAlert", C.DelayAlertSchema, stage6.delayAlerts],
  ["RouteSuggestion", C.RouteSuggestionSchema, stage6.routeSuggestions],
  [
    "HealthFile",
    C.HealthFileSchema,
    [
      {
        id: "health-file-sample",
        tenantId: "ten-ls",
        purpose: "allergy_plan",
        learnerId: "lrn-sample",
        contentType: "application/pdf",
        sizeBytes: 100,
        uploadedByStaffProfileId: "rp-sample",
        completedAt: "2026-11-01T10:00:00Z",
      },
    ],
  ],
  [
    "HealthFileUpload",
    C.HealthFileUploadSchema,
    [
      {
        fileId: "health-file-sample",
        upload: {
          url: "https://files.example.test/uploads/sample",
          fields: { key: "sample" },
          expiresAt: "2026-11-01T10:15:00Z",
        },
      },
    ],
  ],
  [
    "RiskSignalSetting",
    C.RiskSignalSettingSchema,
    [
      {
        tenantId: "ten-ls",
        enabled: false,
        piaFileId: null,
        changedByStaffProfileId: null,
        changedAt: null,
      },
    ],
  ],
  // Stage 6 part 2 (NEX-647)
  ["HostelBlock", C.HostelBlockSchema, HOSTEL_BLOCKS],
  ["HostelRoom", C.HostelRoomSchema, HOSTEL_ROOMS],
  ["BedAllocation", C.BedAllocationSchema, BED_ALLOCATIONS],
  ["RollCall", C.RollCallSchema, ROLL_CALLS],
  ["RollCallMark", C.RollCallMarkSchema, ROLL_CALL_MARKS],
  ["OutPass", C.OutPassSchema, OUT_PASSES],
  ["MessSubscription", C.MessSubscriptionSchema, MESS_SUBSCRIPTIONS],
  ["AllocationSuggestion", C.AllocationSuggestionSchema, ALLOCATION_SUGGESTIONS],
  ["CampusEvent", C.CampusEventSchema, CAMPUS_EVENTS],
  ["Club", C.ClubSchema, CLUBS],
  ["ClubMembership", C.ClubMembershipSchema, CLUB_MEMBERSHIPS],
  ["EventRegistration", C.EventRegistrationSchema, EVENT_REGISTRATIONS],
  ["House", C.HouseSchema, HOUSES],
  ["HousePoint", C.HousePointSchema, HOUSE_POINTS],
  ["EventPlanDraft", C.EventPlanDraftSchema, EVENT_PLAN_DRAFTS],
  ["SportTeam", C.SportTeamSchema, SPORT_TEAMS],
  ["Fixture", C.FixtureSchema, SPORT_FIXTURES],
  ["MatchContribution", C.MatchContributionSchema, MATCH_CONTRIBUTIONS],
  ["TrainingSession", C.TrainingSessionSchema, TRAINING_SESSIONS],
  ["TrainingAttendance", C.TrainingAttendanceSchema, TRAINING_ATTENDANCE],
  ["FitnessRecord", C.FitnessRecordSchema, FITNESS_RECORDS],
  ["Trip", C.TripSchema, TRIPS],
  ["TripVersion", C.TripVersionSchema, TRIP_VERSIONS],
  ["TripAiDraft", C.TripAiDraftSchema, TRIP_AI_DRAFTS],
  ["RiskAssessment", C.RiskAssessmentSchema, RISK_ASSESSMENTS],
  ["TripConsent", C.TripConsentSchema, TRIP_CONSENTS],
  ["TripPayment", C.TripPaymentSchema, TRIP_PAYMENTS],
  ["TripRefund", C.TripRefundSchema, [TRIP_REFUND]],
  [
    "TripRefundRun",
    C.TripRefundRunSchema,
    [{ tripId: TRIP_REFUND.tripId, refunds: [TRIP_REFUND], otherPaymentCount: 1 }],
  ],
  ["TripRollCall", C.TripRollCallSchema, TRIP_ROLL_CALLS],
  [
    "JourneyView",
    C.JourneyViewSchema,
    [
      {
        tripId: "trip-sample",
        tripTitle: "Museum visit",
        tripStatus: "confirmed",
        tripVersion: 1,
        leaderStaffProfileId: "rp-sample",
        canPlan: true,
        canRecord: true,
        isLeader: true,
        planLocked: false,
        participants: [{ kind: "learner", refId: "lrn-sample", name: "Mia", roleLabel: null }],
        checkpoints: [
          {
            id: "trip-checkpoint-sample",
            position: 0,
            kind: "departure",
            name: "Leaving campus",
            place: "North gate",
            plannedAt: "2026-12-20T07:00:00Z",
            expectedCount: 1,
            confirmedCount: 1,
            missingCount: 0,
            people: [
              {
                kind: "learner",
                refId: "lrn-sample",
                name: "Mia",
                roleLabel: null,
                status: "present",
                recordedAt: "2026-12-20T07:01:00Z",
                recordedByStaffProfileId: "rp-sample",
                recordedByName: "Leader",
              },
            ],
            cleared: true,
            clearance: {
              id: "trip-journey-clearance-sample",
              clearedAt: "2026-12-20T07:02:00Z",
              clearedByStaffProfileId: "rp-sample",
              clearedByName: "Leader",
              exceptedPeople: [],
              hasReason: false,
            },
          },
        ],
      },
    ],
  ],
  [
    "JourneyExceptions",
    C.JourneyExceptionsSchema,
    [
      {
        tripId: "trip-sample",
        tripVersion: 1,
        items: [
          {
            clearanceId: "trip-journey-clearance-sample",
            checkpointId: "trip-checkpoint-sample",
            clearedAt: "2026-12-20T07:02:00Z",
            clearedByStaffProfileId: "rp-sample",
            clearedByName: "Leader",
            exceptedPeople: [{ kind: "learner", refId: "lrn-sample" }],
            reason: "Stayed with parent",
          },
        ],
      },
    ],
  ],
  [
    "TripTravelView",
    C.TripTravelViewSchema,
    [
      {
        tripId: "trip-sample",
        tripVersion: 1,
        returnDate: "2026-12-22",
        timeZone: "UTC",
        canManage: true,
        canEditRule: true,
        drivingRule: {
          institutionId: "inst-1",
          maxDriveMinutes: 240,
          minBreakMinutes: 45,
          maxDailyDriveMinutes: 540,
          source: "Regional Transport Act s.14",
          verifiedByStaffProfileId: "rp-1",
          verifiedByName: "Alex Morgan",
          verifiedAt: "2026-12-10T09:00:00Z",
        },
        ruleStatus: "within_rule",
        breaches: [],
        buses: [
          {
            busId: "trip-bus-1",
            label: "Coach 1",
            seats: 40,
            isHired: true,
            vehicleId: null,
            ownVehiclePlate: null,
            ownFitnessExpiresOn: null,
            ownFitnessValid: null,
            schoolPhone: "+442079460000",
            stops: [
              {
                id: "trip-bus-stop-1",
                position: 0,
                kind: "rest",
                place: "Highway Plaza",
                plannedAt: "2026-12-20T09:00:00Z",
                minutes: 30,
                checkpointId: null,
              },
            ],
            drivers: [
              {
                id: "trip-bus-driver-1",
                position: 0,
                role: "primary",
                staffProfileId: null,
                driverName: null,
                startsAt: "2026-12-20T06:00:00Z",
                endsAt: "2026-12-20T09:00:00Z",
              },
            ],
            hired: {
              company: "Premier Coaches",
              plate: "KA01AB1234",
              seats: 40,
              hasDriverContact: true,
              papers: [
                {
                  kind: "registration",
                  last4: "AB12",
                  validUntil: "2026-12-31",
                  validForReturn: true,
                  checkedByName: "Alex Morgan",
                  checkedAt: "2026-12-10T09:00:00Z",
                },
              ],
              missingPapers: ["insurance", "permit", "fitness", "driver_licence"],
              expiredPapers: [],
              readyForDeparture: false,
            },
            readyForDeparture: false,
          },
        ],
        allBusesReady: false,
      },
    ],
  ],
  [
    "HiredDriverContacts",
    C.HiredDriverContactsSchema,
    [
      {
        tripId: "trip-sample",
        tripVersion: 1,
        items: [
          {
            busId: "trip-bus-1",
            busLabel: "Coach 1",
            company: "Premier Coaches",
            plate: "KA01AB1234",
            driverName: "Ramesh Driver",
            driverPhone: "+919876543210",
          },
        ],
      },
    ],
  ],
  [
    "TripDriverSheet",
    C.TripDriverSheetSchema,
    [
      {
        tripTitle: "Science camp",
        busLabel: "Coach 1",
        destination: "Hill Station",
        departsAt: "2026-12-20T06:00:00Z",
        returnsAt: "2026-12-22T18:00:00Z",
        timeZone: "UTC",
        schoolName: "Riverside School",
        schoolPhone: "+442079460000",
        stops: [
          {
            kind: "rest",
            place: "Highway Plaza",
            plannedAt: "2026-12-20T09:00:00Z",
            minutes: 30,
          },
        ],
      },
    ],
  ],
  [
    "TripReadiness",
    C.TripReadinessSchema,
    [
      {
        tripId: "trip-sample",
        tripVersion: 2,
        tripStatus: "open_for_consent",
        ready: false,
        items: [
          {
            code: "consent",
            safety: true,
            state: "open",
            openCount: 1,
            people: [{ kind: "learner", refId: "learner-1", name: "Sample learner" }],
            waivedCount: null,
          },
          {
            code: "cost",
            safety: false,
            state: "open",
            openCount: null,
            people: [],
            waivedCount: null,
          },
        ],
        consentVersions: [
          {
            version: 2,
            givenCount: 0,
            waiting: [{ learnerId: "learner-1", name: "Sample learner", state: "missing" }],
          },
        ],
      },
    ],
  ],
  [
    "TripMessages",
    C.TripMessagesSchema,
    [
      {
        tripId: "trip-sample",
        items: [
          {
            id: "tmg-sample",
            learnerId: "learner-1",
            name: "Sample learner",
            kind: "left",
            countedAt: "2026-12-20T07:00:00Z",
          },
        ],
      },
    ],
  ],
  [
    "TripMovementsView",
    C.TripMovementsViewSchema,
    [
      {
        tripId: "trip-sample",
        tripVersion: 1,
        tripStatus: "running",
        canManage: true,
        canRecord: true,
        isLeader: true,
        missingAlertMinutes: 15,
        steps: ["recount_immediate_area", "assign_family_caller"],
        staffCallList: [
          {
            staffProfileId: "rp-staff-1",
            name: "Alex Morgan",
            role: "leader",
            phone: "+447700900001",
          },
        ],
        canStartEmergency: false,
        activeEmergencyEventId: null,
        learners: [{ learnerId: "lrn-1", isMinor: true }],
        allowedCollectors: [
          {
            learnerId: "lrn-1",
            collectorKind: "guardian",
            collectorRefId: "per-1",
            label: "Hannah Reed",
          },
        ],
        movements: [
          {
            id: "trip-movement-1",
            checkpointId: "cp-1",
            checkpointName: "Museum arrival",
            personKind: "learner",
            personRefId: "lrn-1",
            personName: "Oliver Reed",
            kind: "hospital",
            collectorKind: null,
            verification: null,
            accompanyingStaffProfileId: "rp-staff-1",
            accompanyingStaffName: "Alex Morgan",
            recordedAt: "2026-12-12T10:15:00Z",
            recordedByStaffProfileId: "rp-staff-1",
            recordedByName: "Alex Morgan",
          },
        ],
        missingCases: [
          {
            id: "trip-missing-case-1",
            checkpointId: "cp-1",
            checkpointName: "Museum arrival",
            personKind: "learner",
            personRefId: "lrn-1",
            personName: "Oliver Reed",
            status: "open",
            openedAt: "2026-12-12T10:20:00Z",
            openedByStaffProfileId: "rp-staff-1",
            openedByName: "Alex Morgan",
            lastConfirmedCheckpointId: "cp-0",
            lastConfirmedCheckpointName: "School gate",
            lastConfirmedAt: "2026-12-12T08:00:00Z",
            lastConfirmedByName: "Alex Morgan",
            familyCallStaffProfileId: null,
            familyCallStaffName: null,
            familyCallClaimedAt: null,
            familyCallMadeAt: null,
            emergencyEventId: null,
            closedAt: null,
            closedByName: null,
            foundCheckpointId: null,
            foundCheckpointName: null,
          },
        ],
      },
    ],
  ],
  [
    "TripStaysView",
    C.TripStaysViewSchema,
    [
      {
        tripId: "trip-sample",
        tripVersion: 1,
        overnight: true,
        timeZone: "Asia/Kolkata",
        canManage: true,
        rooms: [
          {
            id: "room-1",
            position: 0,
            stayPlace: "Hill Lodge",
            label: "Room 101",
            beds: 4,
            occupantKind: "learner",
          },
        ],
        nights: [
          {
            night: "2026-12-21",
            dutyStaff: [{ staffProfileId: "rp-1", name: "Elena Ruiz" }],
            hasDuty: true,
            canCheck: true,
            rooms: [
              {
                roomId: "room-1",
                stayPlace: "Hill Lodge",
                label: "Room 101",
                beds: 4,
                occupantKind: "learner",
                occupants: [{ personKind: "learner", personRefId: "lrn-1", name: "Mia Patel" }],
              },
            ],
            unassignedLearners: [],
            nightCheck: {
              checkpointId: "cp-night-1",
              kind: "night_check",
              expectedCount: 1,
              confirmedCount: 1,
              missingCount: 0,
              cleared: true,
              roomCounts: [
                {
                  roomId: "room-1",
                  stayPlace: "Hill Lodge",
                  label: "Room 101",
                  occupantKind: "learner",
                  expectedCount: 1,
                  confirmedCount: 1,
                  missingCount: 0,
                },
              ],
              unassignedExpected: 0,
              unassignedConfirmed: 0,
            },
            morningCheck: null,
          },
        ],
        nightsWithoutDuty: [],
        uncheckedCount: 1,
        changeReasons: ["rebalance", "supervision", "maintenance", "family_request", "other"],
      },
    ],
  ],
  [
    "TripGroupsView",
    C.TripGroupsViewSchema,
    [
      {
        tripId: "trip-sample",
        tripVersion: 1,
        canManage: true,
        buses: [
          {
            id: "trip-bus-sample",
            position: 0,
            label: "Bus A",
            seats: 20,
            usedSeats: 1,
            vehicleId: null,
            studentLeaderLearnerId: null,
            studentLeaderName: null,
            studentLeaderMinAge: null,
            studentLeaderActive: false,
          },
        ],
        groups: [
          {
            id: "trip-group-sample",
            busId: "trip-bus-sample",
            position: 0,
            label: "Blue",
            staffProfileId: "rp-sample",
            staffName: "Leader",
          },
        ],
        placements: [
          {
            personKind: "learner",
            personRefId: "lrn-sample",
            name: "Mia",
            busId: "trip-bus-sample",
            busLabel: "Bus A",
            groupId: "trip-group-sample",
            groupLabel: "Blue",
            effectiveAt: "2026-12-20T06:00:00Z",
          },
        ],
        unplacedCount: 0,
        pendingLeaderMarks: [],
        ownPlacements: [
          {
            learnerId: "lrn-sample",
            busLabel: "Bus A",
            groupLabel: "Blue",
            leaderBusId: null,
          },
        ],
      },
    ],
  ],
  [
    "TripOccasionPrefill",
    C.TripOccasionPrefillSchema,
    [
      {
        occasionKind: "event",
        sourceRefId: "evt-sample",
        sourceTitle: "Science Fair",
        sourceStatus: "published",
        sourceCancelled: false,
        campusId: "cmp-sample",
        suggestedTitle: "Science Fair",
        suggestedDestination: "City Hall",
        suggestedDepartsAt: "2026-12-20T09:00:00Z",
        suggestedReturnsAt: "2026-12-20T15:00:00Z",
        learnerIds: ["lrn-sample"],
        learners: [{ learnerId: "lrn-sample", name: "Mia" }],
      },
    ],
  ],
  [
    "TripOccasionSync",
    C.TripOccasionSyncSchema,
    [
      {
        tripId: "trip-sample",
        occasionKind: "event",
        sourceRefId: "evt-sample",
        sourceAvailable: true,
        sourceTitle: "Science Fair",
        sourceStatus: "cancelled",
        sourceCancelled: true,
        addedLearners: [{ learnerId: "lrn-sample", name: "Mia" }],
        removedLearners: [],
        canApply: true,
      },
    ],
  ],
  [
    "DayAway",
    C.DayAwaySchema,
    [
      {
        learnerId: "lrn-sample",
        suggestedStatus: "excused",
      },
    ],
  ],
  [
    "StudentBusList",
    C.StudentBusListSchema,
    [
      {
        tripId: "trip-sample",
        tripVersion: 1,
        busId: "trip-bus-sample",
        busLabel: "Bus A",
        checkpoints: [{ id: "trip-checkpoint-sample", name: "Leave", kind: "departure" }],
        riders: [{ learnerId: "lrn-sample", name: "Mia", events: ["boarded"] }],
      },
    ],
  ],
  ["StudentMarkReceipt", C.StudentMarkReceiptSchema, [{ id: "trip-sl-mark-sample" }]],
  ["Recruiter", C.RecruiterSchema, RECRUITERS],
  ["PlacementDrive", C.PlacementDriveSchema, PLACEMENT_DRIVES],
  ["PlacementApplication", C.PlacementApplicationSchema, PLACEMENT_APPLICATIONS],
  ["PlacementOffer", C.PlacementOfferSchema, PLACEMENT_OFFERS],
  ["GuidanceSession", C.GuidanceSessionSchema, GUIDANCE_SESSIONS],
  ["ResumeReview", C.ResumeReviewSchema, RESUME_REVIEWS],
  ["JobMatch", C.JobMatchSchema, JOB_MATCHES],
  ["Internship", C.InternshipSchema, INTERNSHIPS],
  [
    "InternshipHours",
    C.InternshipHoursSchema,
    [
      {
        internshipId: "internship-sample",
        requiredHours: 200,
        approvedHours: 120.5,
        submittedHours: 8,
      },
    ],
  ],
  ["LogbookEntry", C.LogbookEntrySchema, LOGBOOK_ENTRIES],
  ["EmployerReview", C.EmployerReviewSchema, EMPLOYER_REVIEWS],
  ["LogbookSummary", C.LogbookSummarySchema, LOGBOOK_SUMMARIES],
  ["InternationalProfile", C.InternationalProfileSchema, INTERNATIONAL_PROFILES],
  ["VisaRecord", C.VisaRecordSchema, VISA_RECORDS],
  ["ExchangeAgreement", C.ExchangeAgreementSchema, EXCHANGE_AGREEMENTS],
  ["ExchangeEnrolment", C.ExchangeEnrolmentSchema, EXCHANGE_ENROLMENTS],
  ["CreditTransfer", C.CreditTransferSchema, CREDIT_TRANSFERS],
  ["MobilityChecklist", C.MobilityChecklistSchema, MOBILITY_CHECKLISTS],
  ["Alumnus", C.AlumnusSchema, ALUMNI],
  ["AlumniEvent", C.AlumniEventSchema, ALUMNI_EVENTS],
  ["EndowmentFund", C.EndowmentFundSchema, ENDOWMENT_FUNDS],
  ["Campaign", C.CampaignSchema, CAMPAIGNS],
  ["Donation", C.DonationSchema, DONATIONS],
  ["DonorSegment", C.DonorSegmentSchema, DONOR_SEGMENTS],
  ["AppealDraft", C.AppealDraftSchema, APPEAL_DRAFTS],
  [
    "TripMedicalSummary",
    C.TripMedicalSummarySchema,
    [
      {
        tripId: "trip-sample",
        learnerId: "lrn-sample",
        availableFrom: "2026-11-01",
        availableTo: "2026-11-02",
        allergies: [{ allergen: "Pollen", severity: "mild", reaction: null }],
        medications: [
          {
            name: "Sample medicine",
            dose: "One tablet",
            route: "oral",
            schedule: "daily",
            instructions: "With water",
          },
        ],
      },
    ],
  ],
  [
    "TripConsentFile",
    C.TripConsentFileSchema,
    [
      {
        id: "trip-file-sample",
        tenantId: "ten-ls",
        tripId: "trip-sample",
        learnerId: "lrn-sample",
        contentType: "application/pdf",
        sizeBytes: 100,
        uploadedByStaffProfileId: "rp-sample",
        completedAt: "2026-11-01T10:00:00Z",
      },
    ],
  ],
  [
    "PlacementFile",
    C.PlacementFileSchema,
    [
      {
        id: "placement-file-sample",
        tenantId: "ten-ls",
        kind: "resume",
        learnerId: "lrn-sample",
        applicationId: null,
        contentType: "application/pdf",
        sizeBytes: 100,
        uploadedByProfileId: "rp-sample",
        completedAt: "2026-11-01T10:00:00Z",
      },
    ],
  ],
  [
    "InternationalFile",
    C.InternationalFileSchema,
    [
      {
        id: "international-file-sample",
        tenantId: "ten-ls",
        purpose: "passport",
        learnerId: "lrn-sample",
        contentType: "application/pdf",
        sizeBytes: 100,
        uploadedByStaffProfileId: "rp-sample",
        completedAt: "2026-11-01T10:00:00Z",
      },
    ],
  ],
  [
    "TripConsentFileUpload",
    C.TripConsentFileUploadSchema,
    [
      {
        fileId: "file-sample",
        upload: {
          url: "https://files.example.test/uploads/sample",
          fields: { key: "sample" },
          expiresAt: "2026-11-01T10:15:00Z",
        },
      },
    ],
  ],
  [
    "PlacementFileUpload",
    C.PlacementFileUploadSchema,
    [
      {
        fileId: "file-sample",
        upload: {
          url: "https://files.example.test/uploads/sample",
          fields: { key: "sample" },
          expiresAt: "2026-11-01T10:15:00Z",
        },
      },
    ],
  ],
  [
    "InternationalFileUpload",
    C.InternationalFileUploadSchema,
    [
      {
        fileId: "file-sample",
        upload: {
          url: "https://files.example.test/uploads/sample",
          fields: { key: "sample" },
          expiresAt: "2026-11-01T10:15:00Z",
        },
      },
    ],
  ],
  ...STAGE7_CONTRACTS,
];

/** Contracts with no backend response model of their own (`docs/CONTRACTS.md`: "frontend only"). */
export const FRONTEND_ONLY = ["TerminologyPack", "Page", "PageQuery"] as const;

type Json = Record<string, unknown>;

export type ParityContractEntry = readonly [string, z.ZodType, readonly unknown[]];

function mutations(row: Json): Json[] {
  const out: Json[] = [{ ...row, unexpectedField: 1 }];
  for (const [key, value] of Object.entries(row)) {
    const rest = Object.fromEntries(Object.entries(row).filter(([k]) => k !== key));
    out.push(rest, { ...row, [key]: null });
    if (typeof value === "string") out.push({ ...row, [key]: 12345 });
    else if (typeof value === "number") out.push({ ...row, [key]: "12345" });
    else if (typeof value === "boolean") out.push({ ...row, [key]: "yes" });
    else if (Array.isArray(value)) out.push({ ...row, [key]: "not-a-list" });
    else if (value !== null && typeof value === "object") out.push({ ...row, [key]: [] });
  }
  return out;
}

/**
 * Valid demo rows (up to 3) and generated invalid variants of the first, each with Zod's verdict: `valid`, and
 * `shapeValid` = no issue other than a cross-field rule (`custom`).
 */
export function buildParitySamples(contracts: readonly ParityContractEntry[]) {
  return contracts.map(([name, schema, rows]) => {
    const first = rows[0] as Json;
    const samples = [...rows.slice(0, 3), ...mutations(first)].map((sample) => {
      const result = schema.safeParse(sample);
      const shapeValid = result.success || result.error.issues.every((i) => i.code === "custom");
      return { sample, valid: result.success, shapeValid };
    });
    return { contract: name, samples };
  });
}

/** Written to `backend/tests/parity/samples.json` (NEX-059). */
export function paritySamples() {
  return buildParitySamples(CONTRACTS);
}

export function paritySamplesJson(): string {
  return `${JSON.stringify({ frontendOnly: FRONTEND_ONLY, contracts: paritySamples() }, null, 2)}\n`;
}
