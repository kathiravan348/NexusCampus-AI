import type { ConfigEntity, EnquiryStatus, RiskLevel } from "@nexus/contracts";
import type { FeeInvoiceFilter, FeePaymentFilter } from "./modules/m18";
import type { HallTicketFilter } from "./modules/m21";
import type { ReportCardFilter } from "./modules/m22";
import type { AssignmentFilter } from "./modules/m32";
import type { PageAsked } from "./pages";
import type { QueryKey } from "@tanstack/react-query";

/** Tenant + user every scoped key starts with, so one user's cache never serves another (O-3). */
export interface KeyScope {
  readonly tenantId: string;
  readonly userId: string;
}

const scoped = (s: KeyScope, ...rest: readonly unknown[]): QueryKey => [
  "t",
  s.tenantId,
  "u",
  s.userId,
  ...rest,
];

/** One factory for every query key; screens never write keys by hand. */
/** Ends the key of one page; without a page the key also stands for every page when it is refreshed. */
const part = (page: PageAsked | undefined) => (page ? [page] : []);

export const queryKeys = {
  /** Prefix of everything one user may see; invalidate it to refetch all. */
  scope: (s: KeyScope): QueryKey => scoped(s),
  /** Demo sign-in list: shown before anyone signs in, so it has no scope. */
  demoTenants: (): QueryKey => ["public", "m01", "demo-tenants"],
  m01: {
    tenant: (s: KeyScope) => scoped(s, "m01", "tenant"),
    institutionProfile: (s: KeyScope, institutionId: string) =>
      scoped(s, "m01", "institution-profile", institutionId),
    calendars: (s: KeyScope, institutionId: string) => scoped(s, "m01", "calendars", institutionId),
    readiness: (s: KeyScope) => scoped(s, "m01", "readiness"),
    launch: (s: KeyScope, institutionId: string) => scoped(s, "m01", "launch", institutionId),
    localeSettings: (s: KeyScope, institutionId: string | null) =>
      scoped(s, "m01", "locale-settings", institutionId),
  },
  m02: {
    me: (s: KeyScope) => scoped(s, "m02", "me"),
    /** Prefix of every M02 list below; invalidated after each M02 write. */
    all: (s: KeyScope) => scoped(s, "m02"),
    people: (s: KeyScope) => scoped(s, "m02", "people"),
    peoplePage: (s: KeyScope, wanted: unknown) => scoped(s, "m02", "people", "page", wanted),
    staffNames: (s: KeyScope) => scoped(s, "m02", "staff-names"),
    peopleByIds: (s: KeyScope, ids: readonly string[]) => scoped(s, "m02", "people", "by-ids", ids),
    users: (s: KeyScope) => scoped(s, "m02", "users"),
    userPage: (s: KeyScope, wanted: unknown) => scoped(s, "m02", "users", "page", wanted),
    usersByIds: (s: KeyScope, ids: readonly string[]) => scoped(s, "m02", "users", "by-ids", ids),
    usersWithoutStaffProfile: (s: KeyScope) => scoped(s, "m02", "users-without-staff-profile"),
    roles: (s: KeyScope) => scoped(s, "m02", "roles"),
    permissions: (s: KeyScope) => scoped(s, "m02", "permissions"),
    assignments: (s: KeyScope, userIds: readonly string[]) =>
      scoped(s, "m02", "assignments", userIds),
    sessions: (s: KeyScope) => scoped(s, "m02", "sessions"),
    ssoProviders: (s: KeyScope) => scoped(s, "m02", "sso-providers"),
  },
  m03: {
    theme: (s: KeyScope, campusId: string | null) => scoped(s, "m03", "theme", campusId),
    fonts: (s: KeyScope) => scoped(s, "m03", "fonts"),
  },
  m04: {
    textOverrides: (s: KeyScope, locale: string) => scoped(s, "m04", "text-overrides", locale),
    revisions: (s: KeyScope, key: string | null, locale: string | null = null) =>
      scoped(s, "m04", "revisions", key, locale),
  },
  m06: {
    /** Prefix of every M06 query below; invalidated after each M06 write. */
    all: (s: KeyScope) => scoped(s, "m06"),
    audit: (s: KeyScope, filters: unknown, page: number, pageSize: number) =>
      scoped(s, "m06", "audit", filters, page, pageSize),
    consents: (s: KeyScope, wanted: unknown) => scoped(s, "m06", "consents", wanted),
    dataRequests: (s: KeyScope) => scoped(s, "m06", "data-requests"),
    compliancePacks: (s: KeyScope) => scoped(s, "m06", "compliance-packs"),
  },
  m08: {
    customFields: (s: KeyScope, entity: ConfigEntity | null) =>
      scoped(s, "m08", "custom-fields", entity),
    forms: (s: KeyScope) => scoped(s, "m08", "forms"),
    workflows: (s: KeyScope) => scoped(s, "m08", "workflows"),
    numberingFormats: (s: KeyScope) => scoped(s, "m08", "numbering-formats"),
  },
  m09: {
    importJobs: (s: KeyScope) => scoped(s, "m09", "import-jobs"),
    importJobMappings: (s: KeyScope, jobId: string | null) =>
      scoped(s, "m09", "import-jobs", jobId, "mappings"),
    importJobIssues: (s: KeyScope, jobId: string | null) =>
      scoped(s, "m09", "import-jobs", jobId, "issues"),
    comparison: (s: KeyScope, yearId: string | null) => scoped(s, "m09", "comparison", yearId),
  },
  m10: {
    all: (s: KeyScope) => scoped(s, "m10"),
    devices: (s: KeyScope) => scoped(s, "m10", "devices"),
    conflicts: (s: KeyScope) => scoped(s, "m10", "conflicts"),
  },
  m11: {
    all: (s: KeyScope) => scoped(s, "m11"),
    settings: (s: KeyScope) => scoped(s, "m11", "settings"),
    credits: (s: KeyScope) => scoped(s, "m11", "credits"),
  },
  m12: {
    enquiries: (s: KeyScope, status: EnquiryStatus | null) => scoped(s, "m12", "enquiries", status),
    applications: (s: KeyScope) => scoped(s, "m12", "applications"),
    admissionOffers: (s: KeyScope) => scoped(s, "m12", "admission-offers"),
    waitlist: (s: KeyScope) => scoped(s, "m12", "waitlist"),
  },
  m13: {
    learners: (s: KeyScope) => scoped(s, "m13", "learners"),
    learnerPage: (s: KeyScope, wanted: unknown) => scoped(s, "m13", "learners", "page", wanted),
    learnersByIds: (s: KeyScope, by: string, ids: readonly string[]) =>
      scoped(s, "m13", "learners", "by-ids", by, ids),
    learner: (s: KeyScope, learnerId: string | null) => scoped(s, "m13", "learners", learnerId),
    learnerEnrolments: (s: KeyScope, learnerId: string | null) =>
      scoped(s, "m13", "learners", learnerId, "enrolments"),
    learnerDocuments: (s: KeyScope, learnerId: string | null) =>
      scoped(s, "m13", "learners", learnerId, "documents"),
  },
  m14: {
    households: (s: KeyScope, wanted: unknown) => scoped(s, "m14", "households", wanted),
    guardianRelationships: (s: KeyScope, learnerPersonId: string | null) =>
      scoped(s, "m14", "guardian-relationships", learnerPersonId),
    authorisedPickups: (s: KeyScope, learnerPersonId: string | null) =>
      scoped(s, "m14", "authorised-pickups", learnerPersonId),
  },
  m15: {
    programs: (s: KeyScope) => scoped(s, "m15", "programs"),
    yearLevels: (s: KeyScope) => scoped(s, "m15", "year-levels"),
    classGroups: (s: KeyScope) => scoped(s, "m15", "class-groups"),
    subjects: (s: KeyScope) => scoped(s, "m15", "subjects"),
    subjectOfferings: (
      s: KeyScope,
      academicYearId: string | null,
      classGroupId: string | null = null,
    ) =>
      classGroupId === null
        ? scoped(s, "m15", "subject-offerings", academicYearId)
        : scoped(s, "m15", "subject-offerings", academicYearId, classGroupId),
    subjectOfferingsByIds: (s: KeyScope, ids: readonly string[]) =>
      scoped(s, "m15", "subject-offerings", "by-ids", ids),
    teachers: (s: KeyScope) => scoped(s, "m15", "teachers"),
  },
  m16: {
    drafts: (s: KeyScope, group: string) => scoped(s, "m16", "drafts", group),
    rooms: (s: KeyScope) => scoped(s, "m16", "rooms"),
    bellSchedules: (s: KeyScope) => scoped(s, "m16", "bell-schedules"),
    timetableSlots: (s: KeyScope, classGroupId: string | null, staffProfileId: string | null) =>
      scoped(s, "m16", "timetable-slots", classGroupId, staffProfileId),
    teacherLoad: (s: KeyScope, academicYearId: string | null) =>
      scoped(s, "m16", "teacher-load", academicYearId),
  },
  m17: {
    arrivalCheck: (s: KeyScope, id: string) =>
      scoped(s, "m17", "attendance-sessions", id, "arrival-check"),
    attendanceSessions: (s: KeyScope, classGroupId: string | null) =>
      scoped(s, "m17", "attendance-sessions", classGroupId),
    attendanceRoster: (s: KeyScope, sessionId: string | null) =>
      scoped(s, "m17", "attendance-sessions", sessionId, "roster"),
    attendanceMarks: (s: KeyScope, sessionId: string | null) =>
      scoped(s, "m17", "attendance-sessions", sessionId, "marks"),
    daysAway: (s: KeyScope, sessionId: string | null) =>
      scoped(s, "m17", "attendance-sessions", sessionId, "days-away"),
    leaveRequests: (s: KeyScope, waiting: boolean | null) =>
      scoped(s, "m17", "leave-requests", waiting === null ? "all" : String(waiting)),
  },
  m18: {
    feeHeads: (s: KeyScope) => scoped(s, "m18", "fee-heads"),
    feePlans: (s: KeyScope) => scoped(s, "m18", "fee-plans"),
    concessions: (s: KeyScope, page: number | null = null, pageSize: number | null = null) =>
      scoped(s, "m18", "concessions", page, pageSize),
    feeInvoices: (s: KeyScope, filter: FeeInvoiceFilter) =>
      scoped(s, "m18", "fee-invoices", filter),
    feePayments: (s: KeyScope, filter: FeePaymentFilter) =>
      scoped(s, "m18", "fee-payments", filter),
    feeRefunds: (s: KeyScope) => scoped(s, "m18", "fee-refunds"),
  },
  m19: {
    ledgerAccounts: (s: KeyScope) => scoped(s, "m19", "ledger-accounts"),
    journalEntries: (s: KeyScope, page?: PageAsked) =>
      scoped(s, "m19", "journal-entries", ...part(page)),
    budgets: (s: KeyScope) => scoped(s, "m19", "budgets"),
    financialYears: (s: KeyScope) => scoped(s, "m19", "financial-years"),
  },
  m20: {
    gradingSchemes: (s: KeyScope) => scoped(s, "m20", "grading-schemes"),
    assessments: (s: KeyScope, classGroupId: string | null) =>
      scoped(s, "m20", "assessments", classGroupId),
    rubrics: (s: KeyScope) => scoped(s, "m20", "rubrics"),
    assessmentRoster: (s: KeyScope, assessmentId: string | null) =>
      scoped(s, "m20", "assessments", assessmentId, "roster"),
    assessmentMarks: (s: KeyScope, assessmentId: string | null) =>
      scoped(s, "m20", "assessments", assessmentId, "marks"),
  },
  m21: {
    exams: (s: KeyScope) => scoped(s, "m21", "exams"),
    examPapers: (s: KeyScope, examId: string | null) => scoped(s, "m21", "exams", examId, "papers"),
    examCheck: (s: KeyScope, examId: string | null) => scoped(s, "m21", "exams", examId, "check"),
    examSeats: (s: KeyScope, paperId: string | null) =>
      scoped(s, "m21", "exam-papers", paperId, "seats"),
    hallTickets: (s: KeyScope, filter: HallTicketFilter) =>
      scoped(s, "m21", "hall-tickets", filter),
    revaluationRequests: (s: KeyScope) => scoped(s, "m21", "revaluation-requests"),
  },
  m22: {
    reportCards: (s: KeyScope, filter: ReportCardFilter) =>
      scoped(s, "m22", "report-cards", filter),
  },
  m23: {
    issuedDocuments: (s: KeyScope, learnerId: string | null) =>
      scoped(s, "m23", "issued-documents", learnerId),
  },
  m24: {
    messageThreads: (s: KeyScope) => scoped(s, "m24", "message-threads"),
    threadMessages: (s: KeyScope, threadId: string | null) =>
      scoped(s, "m24", "message-threads", threadId, "messages"),
    notices: (s: KeyScope, page: PageAsked) => scoped(s, "m24", "notices", page),
    meetingSlots: (s: KeyScope, slotIds: readonly string[]) =>
      scoped(s, "m24", "meeting-slots", slotIds),
    meetingBookings: (s: KeyScope, page: PageAsked) => scoped(s, "m24", "meeting-bookings", page),
  },
  m28: {
    roleHome: (s: KeyScope) => scoped(s, "m28", "me", "home"),
    attention: (s: KeyScope) => scoped(s, "m28", "me", "attention"),
    figures: (s: KeyScope) => scoped(s, "m28", "me", "figures"),
    moduleFigures: (s: KeyScope, moduleId: string) => scoped(s, "m28", "module-figures", moduleId),
    numbers: (s: KeyScope) => scoped(s, "m28", "me", "numbers"),
    children: (s: KeyScope) => scoped(s, "m28", "me", "children"),
    dashboardKpis: (s: KeyScope) => scoped(s, "m28", "dashboards", "kpis"),
  },
  m29: {
    outcomeFrameworks: (s: KeyScope) => scoped(s, "m29", "outcome-frameworks"),
    outcomes: (s: KeyScope, frameworkId: string | null) =>
      scoped(s, "m29", "outcomes", frameworkId),
    outcomeMappings: (s: KeyScope, frameworkId: string | null) =>
      scoped(s, "m29", "outcome-mappings", frameworkId),
    syllabusUnits: (s: KeyScope, subjectId: string | null) =>
      scoped(s, "m29", "syllabus-units", subjectId),
    lessonPlans: (s: KeyScope, subjectOfferingId: string | null) =>
      scoped(s, "m29", "lesson-plans", subjectOfferingId),
    syllabusCoverage: (s: KeyScope, subjectOfferingId: string | null) =>
      scoped(s, "m29", "syllabus-coverage", subjectOfferingId),
  },
  m30: {
    courseSpaces: (s: KeyScope) => scoped(s, "m30", "course-spaces"),
    courseSpace: (s: KeyScope, courseSpaceId: string | null) =>
      scoped(s, "m30", "course-spaces", courseSpaceId),
    courseModules: (s: KeyScope, courseSpaceId: string | null) =>
      scoped(s, "m30", "course-spaces", courseSpaceId, "modules"),
    courseItems: (s: KeyScope, courseSpaceId: string | null) =>
      scoped(s, "m30", "course-spaces", courseSpaceId, "items"),
    courseProgress: (s: KeyScope, courseSpaceId: string | null) =>
      scoped(s, "m30", "course-spaces", courseSpaceId, "progress"),
    discussionThreads: (s: KeyScope, courseSpaceId: string | null) =>
      scoped(s, "m30", "course-spaces", courseSpaceId, "threads"),
    discussionPosts: (s: KeyScope, threadId: string | null) =>
      scoped(s, "m30", "threads", threadId, "posts"),
  },
  m31: {
    contentItems: (s: KeyScope) => scoped(s, "m31", "content-items"),
    contentItem: (s: KeyScope, contentItemId: string | null) =>
      scoped(s, "m31", "content-items", contentItemId),
    contentAssets: (s: KeyScope) => scoped(s, "m31", "content-assets"),
    contentAttempts: (s: KeyScope, contentItemId: string | null) =>
      scoped(s, "m31", "content-attempts", contentItemId),
  },
  m32: {
    assignments: (s: KeyScope, filter: AssignmentFilter) =>
      scoped(s, "m32", "assignments", "list", filter),
    assignmentCourses: (s: KeyScope) => scoped(s, "m32", "assignment-courses"),
    assignment: (s: KeyScope, assignmentId: string | null) =>
      scoped(s, "m32", "assignments", assignmentId),
    assignmentSubmissions: (s: KeyScope, assignmentId: string | null) =>
      scoped(s, "m32", "assignments", assignmentId, "submissions"),
    submissionFeedback: (s: KeyScope, submissionId: string | null) =>
      scoped(s, "m32", "submissions", submissionId, "feedback"),
    peerReviews: (s: KeyScope, submissionId: string | null) =>
      scoped(s, "m32", "submissions", submissionId, "peer-reviews"),
    originalitySignals: (s: KeyScope, submissionId: string | null) =>
      scoped(s, "m32", "submissions", submissionId, "originality"),
    aiMarkingSuggestions: (s: KeyScope, submissionId: string | null) =>
      scoped(s, "m32", "submissions", submissionId, "ai-suggestions"),
  },
  m33: {
    questionBanks: (s: KeyScope) => scoped(s, "m33", "question-banks"),
    questionItems: (s: KeyScope, bankId: string | null) =>
      scoped(s, "m33", "question-items", bankId),
    onlineTests: (s: KeyScope, courseSpaceId: string | null) =>
      scoped(s, "m33", "online-tests", "by-course-space", courseSpaceId),
    onlineTest: (s: KeyScope, testId: string | null) => scoped(s, "m33", "online-tests", testId),
    testAttempts: (s: KeyScope, testId: string | null) =>
      scoped(s, "m33", "online-tests", testId, "attempts"),
    attemptDelivery: (s: KeyScope, attemptId: string | null) =>
      scoped(s, "m33", "attempts", attemptId, "delivery"),
    testResponses: (s: KeyScope, attemptId: string | null) =>
      scoped(s, "m33", "attempts", attemptId, "responses"),
    itemStatistics: (s: KeyScope, testId: string | null) =>
      scoped(s, "m33", "online-tests", testId, "item-statistics"),
  },
  m34: {
    proctoringSettings: (s: KeyScope, testId: string | null) =>
      scoped(s, "m34", "online-tests", testId, "proctoring"),
    proctoringSessions: (s: KeyScope, testId: string | null) =>
      scoped(s, "m34", "proctoring-sessions", "by-test", testId),
    proctoringFlags: (s: KeyScope, sessionId: string | null) =>
      scoped(s, "m34", "proctoring-sessions", sessionId, "flags"),
    recordingSegments: (s: KeyScope, sessionId: string | null) =>
      scoped(s, "m34", "proctoring-sessions", sessionId, "recordings"),
  },
  m35: {
    masteryRecords: (s: KeyScope, learnerId: string | null, courseSpaceId: string | null) =>
      scoped(s, "m35", "mastery", learnerId, courseSpaceId),
    learningPaths: (s: KeyScope, learnerId: string | null) =>
      scoped(s, "m35", "learning-paths", learnerId),
    tutorSettings: (s: KeyScope, courseSpaceId: string | null) =>
      scoped(s, "m35", "course-spaces", courseSpaceId, "tutor"),
    tutorSessions: (s: KeyScope, courseSpaceId: string | null) =>
      scoped(s, "m35", "tutor-sessions", "by-course-space", courseSpaceId),
    tutorMessages: (s: KeyScope, sessionId: string | null) =>
      scoped(s, "m35", "tutor-sessions", sessionId, "messages"),
  },
  m36: {
    liveSessions: (s: KeyScope, courseSpaceId: string | null) =>
      scoped(s, "m36", "live-sessions", "by-course-space", courseSpaceId),
    liveSession: (s: KeyScope, sessionId: string | null) =>
      scoped(s, "m36", "live-sessions", sessionId),
    liveJoins: (s: KeyScope, sessionId: string | null) =>
      scoped(s, "m36", "live-sessions", sessionId, "joins"),
    liveRecordings: (s: KeyScope, sessionId: string | null) =>
      scoped(s, "m36", "live-sessions", sessionId, "recordings"),
    liveSummary: (s: KeyScope, sessionId: string | null) =>
      scoped(s, "m36", "live-sessions", sessionId, "summary"),
  },
  m37: {
    diaryEntries: (s: KeyScope, learnerId: string | null, date: string | null) =>
      scoped(s, "m37", "diary-entries", learnerId, date),
    observations: (s: KeyScope, learnerId: string | null) =>
      scoped(s, "m37", "observations", learnerId),
    milestoneProgress: (s: KeyScope, learnerId: string | null) =>
      scoped(s, "m37", "milestone-progress", learnerId),
    daySummaries: (s: KeyScope, learnerId: string | null) =>
      scoped(s, "m37", "day-summaries", learnerId),
    pickupChecks: (s: KeyScope, learnerId: string | null, date: string | null) =>
      scoped(s, "m37", "pickup-checks", learnerId, date),
    ratioSnapshots: (s: KeyScope) => scoped(s, "m37", "ratio-snapshots"),
  },
  m38: {
    supportPlans: (s: KeyScope, learnerId: string | null) =>
      scoped(s, "m38", "support-plans", "list", learnerId),
    supportPlan: (s: KeyScope, planId: string | null) => scoped(s, "m38", "support-plans", planId),
    supportPlanGoals: (s: KeyScope, planId: string | null) =>
      scoped(s, "m38", "support-plans", planId, "goals"),
    supportPlanAccommodations: (s: KeyScope, planId: string | null) =>
      scoped(s, "m38", "support-plans", planId, "accommodations"),
    supportPlanSessions: (s: KeyScope, planId: string | null) =>
      scoped(s, "m38", "support-plans", planId, "sessions"),
    supportPlanProgress: (s: KeyScope, planId: string | null) =>
      scoped(s, "m38", "support-plans", planId, "progress"),
  },
  m39: {
    catalogueRecords: (s: KeyScope) => scoped(s, "m39", "catalogue-records", "list"),
    catalogueRecord: (s: KeyScope, recordId: string | null) =>
      scoped(s, "m39", "catalogue-records", recordId),
    libraryCopies: (s: KeyScope, recordId: string | null) =>
      scoped(s, "m39", "library-copies", recordId),
    loans: (s: KeyScope, borrowerProfileId: string | null) =>
      scoped(s, "m39", "loans", borrowerProfileId),
    holds: (s: KeyScope, borrowerProfileId: string | null) =>
      scoped(s, "m39", "holds", borrowerProfileId),
    libraryFines: (s: KeyScope, borrowerProfileId: string | null) =>
      scoped(s, "m39", "library-fines", borrowerProfileId),
    readingRecommendations: (s: KeyScope, borrowerProfileId: string | null) =>
      scoped(s, "m39", "reading-recommendations", borrowerProfileId),
  },
  m40: {
    testSeries: (s: KeyScope) => scoped(s, "m40", "test-series", "list"),
    testSeriesRanks: (s: KeyScope, seriesId: string | null) =>
      scoped(s, "m40", "test-series", seriesId, "ranks"),
    doubts: (s: KeyScope, learnerId: string | null) =>
      scoped(s, "m40", "doubts", "list", learnerId),
    doubtAnswers: (s: KeyScope, doubtId: string | null) =>
      scoped(s, "m40", "doubts", doubtId, "answers"),
    weakTopicPlans: (s: KeyScope, learnerId: string | null) =>
      scoped(s, "m40", "weak-topic-plans", learnerId),
    parentReports: (s: KeyScope, learnerId: string | null) =>
      scoped(s, "m40", "parent-reports", learnerId),
  },
  m41: {
    catalogueCourses: (s: KeyScope) => scoped(s, "m41", "catalogue-courses"),
    sessionPacks: (s: KeyScope) => scoped(s, "m41", "session-packs"),
    packPurchases: (s: KeyScope, learnerId: string | null) =>
      scoped(s, "m41", "pack-purchases", learnerId),
    classSessions: (s: KeyScope, from: string | null, to: string | null) =>
      scoped(s, "m41", "class-sessions", from, to),
    sessionBookings: (s: KeyScope, sessionId: string | null) =>
      scoped(s, "m41", "session-bookings", sessionId),
    levelExams: (s: KeyScope, learnerId: string | null) =>
      scoped(s, "m41", "level-exams", learnerId),
    practiceFeedback: (s: KeyScope, learnerId: string | null) =>
      scoped(s, "m41", "practice-feedback", learnerId),
  },
  m42: {
    programRequirements: (s: KeyScope) => scoped(s, "m42", "program-requirements"),
    registrationWindows: (s: KeyScope) => scoped(s, "m42", "registration-windows"),
    electiveRegistrations: (s: KeyScope, learnerId: string | null, windowId: string | null) =>
      scoped(s, "m42", "elective-registrations", learnerId, windowId),
    degreeAudits: (s: KeyScope, learnerId: string | null) =>
      scoped(s, "m42", "degree-audits", learnerId),
    theses: (s: KeyScope, learnerId: string | null) => scoped(s, "m42", "theses", learnerId),
    pathAdvice: (s: KeyScope, learnerId: string | null) =>
      scoped(s, "m42", "path-advice", learnerId),
  },
  m43: {
    storeProducts: (s: KeyScope) => scoped(s, "m43", "store-products", "list"),
    storeProduct: (s: KeyScope, productId: string) =>
      scoped(s, "m43", "store-products", "detail", productId),
    coupons: (s: KeyScope) => scoped(s, "m43", "coupons"),
    storeOrders: (s: KeyScope) => scoped(s, "m43", "store-orders", "list"),
    storeOrder: (s: KeyScope, orderId: string) =>
      scoped(s, "m43", "store-orders", "detail", orderId),
    storeSubscriptions: (s: KeyScope) => scoped(s, "m43", "store-subscriptions"),
    affiliates: (s: KeyScope) => scoped(s, "m43", "affiliates"),
    affiliateConversions: (s: KeyScope) => scoped(s, "m43", "affiliate-conversions"),
  },
  m44: {
    surveys: (s: KeyScope) => scoped(s, "m44", "surveys", "list"),
    survey: (s: KeyScope, surveyId: string) => scoped(s, "m44", "surveys", "detail", surveyId),
    results: (s: KeyScope, surveyId: string) => scoped(s, "m44", "surveys", surveyId, "results"),
    themes: (s: KeyScope, surveyId: string) => scoped(s, "m44", "surveys", surveyId, "themes"),
    answered: (s: KeyScope) => scoped(s, "m44", "surveys", "answered"),
  },
  m45: {
    templates: (s: KeyScope) => scoped(s, "m45", "credential-templates"),
    issuedCredentials: (s: KeyScope) => scoped(s, "m45", "issued-credentials", "list"),
    hidden: (s: KeyScope) => scoped(s, "m45", "issued-credentials", "hidden"),
    issuedCredential: (s: KeyScope, credentialId: string) =>
      scoped(s, "m45", "issued-credentials", "detail", credentialId),
    verification: (code: string): QueryKey => ["public", "m45", "credential-verifications", code],
  },
  m46: {
    engagementSnapshots: (s: KeyScope, learnerId: string | null) =>
      scoped(s, "m46", "engagement", learnerId),
    riskScores: (s: KeyScope, learnerId: string | null, level: RiskLevel | null) =>
      scoped(s, "m46", "risk-scores", "list", learnerId, level),
    riskScore: (s: KeyScope, riskScoreId: string | null) =>
      scoped(s, "m46", "risk-scores", riskScoreId),
    interventions: (s: KeyScope, learnerId: string | null) =>
      scoped(s, "m46", "interventions", learnerId),
  },
  m47: {
    positions: (s: KeyScope) => scoped(s, "m47", "positions"),
    staffMembers: (s: KeyScope) => scoped(s, "m47", "staff-members"),
    staffEmployments: (s: KeyScope) => scoped(s, "m47", "staff-employments", "list"),
    staffEmployment: (s: KeyScope, staffEmploymentId: string | null) =>
      scoped(s, "m47", "staff-employments", "detail", staffEmploymentId),
    onboardingTasks: (s: KeyScope, staffEmploymentId: string | null) =>
      scoped(s, "m47", "onboarding-tasks", staffEmploymentId),
    jobPosts: (s: KeyScope) => scoped(s, "m47", "job-posts", "list"),
    jobPost: (s: KeyScope, jobPostId: string | null) =>
      scoped(s, "m47", "job-posts", "detail", jobPostId),
    applicants: (s: KeyScope, jobPostId: string | null) =>
      scoped(s, "m47", "applicants", "list", jobPostId),
    applicant: (s: KeyScope, applicantId: string | null) =>
      scoped(s, "m47", "applicants", "detail", applicantId),
    interviews: (s: KeyScope, applicantId: string | null) =>
      scoped(s, "m47", "interviews", applicantId),
    offers: (s: KeyScope, applicantId: string | null) => scoped(s, "m47", "offers", applicantId),
    cvScreeningSuggestions: (s: KeyScope, applicantId: string | null) =>
      scoped(s, "m47", "cv-screening-suggestions", applicantId),
  },
  m48: {
    payrollRulePacks: (s: KeyScope) => scoped(s, "m48", "payroll-rule-packs"),
    salaryStructures: (s: KeyScope, staffEmploymentId: string | null) =>
      scoped(s, "m48", "salary-structures", staffEmploymentId),
    payRuns: (s: KeyScope) => scoped(s, "m48", "pay-runs", "list"),
    payRun: (s: KeyScope, payRunId: string | null) =>
      scoped(s, "m48", "pay-runs", "detail", payRunId),
    payslips: (
      s: KeyScope,
      payRunId: string | null,
      staffProfileId: string | null,
      page: PageAsked | null = null,
    ) => scoped(s, "m48", "payslips", "list", payRunId, staffProfileId, page),
    payslip: (s: KeyScope, payslipId: string | null) =>
      scoped(s, "m48", "payslips", "detail", payslipId),
    statutoryFilings: (s: KeyScope, page: PageAsked) => scoped(s, "m48", "statutory-filings", page),
    bankPaymentFiles: (s: KeyScope, page: PageAsked) =>
      scoped(s, "m48", "bank-payment-files", page),
    payrollAnomalyFlags: (s: KeyScope, payRunId: string | null) =>
      scoped(s, "m48", "payroll-anomaly-flags", payRunId),
  },
  m49: {
    shifts: (s: KeyScope) => scoped(s, "m49", "shifts"),
    shiftAssignments: (s: KeyScope, staffProfileId: string | null) =>
      scoped(s, "m49", "shift-assignments", staffProfileId),
    staffClockEvents: (s: KeyScope, staffProfileId: string | null, page: PageAsked | null) =>
      scoped(s, "m49", "staff-clock-events", staffProfileId, page),
    staffAttendanceDays: (s: KeyScope, staffProfileId: string | null, page: PageAsked | null) =>
      scoped(s, "m49", "staff-attendance-days", staffProfileId, page),
    leaveTypes: (s: KeyScope) => scoped(s, "m49", "leave-types"),
    leavePolicies: (s: KeyScope) => scoped(s, "m49", "leave-policies"),
    leaveBalances: (s: KeyScope, staffProfileId: string | null) =>
      scoped(s, "m49", "leave-balances", staffProfileId),
    staffLeaveRequests: (s: KeyScope, staffProfileId: string | null, page: PageAsked | null) =>
      scoped(s, "m49", "staff-leave-requests", "list", staffProfileId, page),
    leaveToDecide: (s: KeyScope, page: PageAsked) =>
      scoped(s, "m49", "staff-leave-requests", "to-decide", page),
    staffLeaveRequest: (s: KeyScope, leaveRequestId: string | null) =>
      scoped(s, "m49", "staff-leave-requests", "detail", leaveRequestId),
  },
  m50: {
    appraisalCycles: (s: KeyScope) => scoped(s, "m50", "appraisal-cycles"),
    staffGoals: (s: KeyScope, staffEmploymentId: string | null) =>
      scoped(s, "m50", "staff-goals", staffEmploymentId),
    staffObservations: (s: KeyScope, staffProfileId: string | null) =>
      scoped(s, "m50", "staff-observations", "list", staffProfileId),
    staffObservation: (s: KeyScope, observationId: string | null) =>
      scoped(s, "m50", "staff-observations", "detail", observationId),
    appraisalReviews: (
      s: KeyScope,
      appraisalCycleId: string | null,
      staffEmploymentId: string | null,
    ) => scoped(s, "m50", "appraisal-reviews", "list", appraisalCycleId, staffEmploymentId),
    appraisalReview: (s: KeyScope, appraisalReviewId: string | null) =>
      scoped(s, "m50", "appraisal-reviews", "detail", appraisalReviewId),
    pdCourses: (s: KeyScope) => scoped(s, "m50", "pd-courses"),
    staffCertifications: (s: KeyScope, staffProfileId: string | null) =>
      scoped(s, "m50", "staff-certifications", staffProfileId),
    appraisalAiSuggestions: (
      s: KeyScope,
      observationId: string | null,
      appraisalReviewId: string | null,
    ) => scoped(s, "m50", "appraisal-ai-suggestions", observationId, appraisalReviewId),
  },
  m51: {
    coverRequests: (s: KeyScope, date: string | null) =>
      scoped(s, "m51", "cover-requests", "list", date),
    coverRequest: (s: KeyScope, coverRequestId: string | null) =>
      scoped(s, "m51", "cover-requests", "detail", coverRequestId),
    coverAssignments: (s: KeyScope, coverRequestId: string | null) =>
      scoped(s, "m51", "cover-assignments", coverRequestId),
    coverProposals: (s: KeyScope, coverRequestId: string | null) =>
      scoped(s, "m51", "cover-proposals", coverRequestId),
    coverFairnessRules: (s: KeyScope) => scoped(s, "m51", "cover-fairness-rules"),
    coverLoads: (s: KeyScope, weekStart: string | null) =>
      scoped(s, "m51", "cover-loads", weekStart),
  },
  m57: {
    inventoryStores: (s: KeyScope) => scoped(s, "m57", "inventory-stores"),
    stockItems: (s: KeyScope) => scoped(s, "m57", "stock-items"),
    stockMovements: (
      s: KeyScope,
      storeId: string | null,
      stockItemId: string | null,
      page?: PageAsked,
    ) => scoped(s, "m57", "stock-movements", storeId, stockItemId, ...part(page)),
    stockLevels: (s: KeyScope, storeId: string | null, page?: PageAsked) =>
      scoped(s, "m57", "stock-levels", storeId, ...part(page)),
    assets: (s: KeyScope, asked?: PageAsked) => scoped(s, "m57", "assets", "list", ...part(asked)),
    asset: (s: KeyScope, assetId: string | null) => scoped(s, "m57", "assets", "detail", assetId),
    assetDepreciations: (s: KeyScope, assetId: string | null) =>
      scoped(s, "m57", "asset-depreciations", assetId),
    stockCounts: (s: KeyScope, storeId: string | null) => scoped(s, "m57", "stock-counts", storeId),
    stockCountLines: (s: KeyScope, stockCountId: string | null) =>
      scoped(s, "m57", "stock-count-lines", stockCountId),
    assetAudits: (s: KeyScope) => scoped(s, "m57", "asset-audits"),
    assetAuditLines: (s: KeyScope, assetAuditId: string | null) =>
      scoped(s, "m57", "asset-audit-lines", assetAuditId),
    stockReorderSuggestions: (s: KeyScope, storeId: string | null, page?: PageAsked) =>
      scoped(s, "m57", "stock-reorder-suggestions", storeId, ...part(page)),
  },
  m58: {
    vendors: (s: KeyScope) => scoped(s, "m58", "vendors"),
    purchaseRequisitions: (s: KeyScope, page?: PageAsked) =>
      scoped(s, "m58", "purchase-requisitions", "list", ...part(page)),
    purchaseRequisition: (s: KeyScope, requisitionId: string | null) =>
      scoped(s, "m58", "purchase-requisitions", "detail", requisitionId),
    vendorQuotes: (s: KeyScope, requisitionId: string | null) =>
      scoped(s, "m58", "vendor-quotes", requisitionId),
    procurementQuoteComparisons: (s: KeyScope, requisitionId: string | null) =>
      scoped(s, "m58", "procurement-quote-comparisons", requisitionId),
    purchaseOrders: (s: KeyScope, page?: PageAsked) =>
      scoped(s, "m58", "purchase-orders", "list", ...part(page)),
    purchaseOrder: (s: KeyScope, purchaseOrderId: string | null) =>
      scoped(s, "m58", "purchase-orders", "detail", purchaseOrderId),
    goodsReceipts: (s: KeyScope, purchaseOrderId: string | null) =>
      scoped(s, "m58", "goods-receipts", purchaseOrderId),
    vendorInvoices: (s: KeyScope, purchaseOrderId: string | null, page?: PageAsked) =>
      scoped(s, "m58", "vendor-invoices", purchaseOrderId, ...part(page)),
    purchaseThreeWayMatches: (s: KeyScope, purchaseOrderId: string | null) =>
      scoped(s, "m58", "purchase-three-way-matches", purchaseOrderId),
  },
  m59: {
    facilityBookings: (s: KeyScope, page?: PageAsked) =>
      scoped(s, "m59", "facility-bookings", ...part(page)),
    maintenanceTickets: (s: KeyScope, page?: PageAsked) =>
      scoped(s, "m59", "maintenance-tickets", "list", ...part(page)),
    maintenanceTicket: (s: KeyScope, ticketId: string | null) =>
      scoped(s, "m59", "maintenance-tickets", "detail", ticketId),
    maintenancePlans: (s: KeyScope) => scoped(s, "m59", "maintenance-plans"),
    maintenanceAiTriages: (s: KeyScope, ticketId: string | null) =>
      scoped(s, "m59", "maintenance-ai-triages", ticketId),
  },
  m63: {
    serviceCatalogueItems: (s: KeyScope) => scoped(s, "m63", "service-catalogue-items"),
    serviceRequests: (s: KeyScope) => scoped(s, "m63", "service-requests", "list"),
    serviceRequest: (s: KeyScope, serviceRequestId: string | null) =>
      scoped(s, "m63", "service-requests", "detail", serviceRequestId),
    serviceRequestEvents: (s: KeyScope, serviceRequestId: string | null) =>
      scoped(s, "m63", "service-request-events", serviceRequestId),
    serviceDeskAiSuggestions: (s: KeyScope, serviceRequestId: string | null) =>
      scoped(s, "m63", "service-desk-ai-suggestions", serviceRequestId),
  },
  m71: {
    researchProjects: (s: KeyScope) => scoped(s, "m71", "research-projects", "list"),
    researchProject: (s: KeyScope, projectId: string | null) =>
      scoped(s, "m71", "research-projects", "detail", projectId),
    researchGrants: (s: KeyScope, projectId: string | null) =>
      scoped(s, "m71", "research-grants", projectId),
    researchBudgetLines: (s: KeyScope, grantId: string | null) =>
      scoped(s, "m71", "research-budget-lines", grantId),
    researchPublications: (s: KeyScope, projectId: string | null) =>
      scoped(s, "m71", "research-publications", projectId),
    researchEthicsApprovals: (s: KeyScope, projectId: string | null) =>
      scoped(s, "m71", "research-ethics-approvals", projectId),
  },
  m72: {
    accreditationFrameworks: (s: KeyScope) => scoped(s, "m72", "accreditation-frameworks"),
    accreditationCriteria: (s: KeyScope, frameworkId: string | null) =>
      scoped(s, "m72", "accreditation-criteria", frameworkId),
    accreditationEvidenceLinks: (s: KeyScope, criterionId: string | null) =>
      scoped(s, "m72", "accreditation-evidence-links", criterionId),
    accreditationSelfStudyReports: (s: KeyScope, frameworkId: string | null) =>
      scoped(s, "m72", "accreditation-self-study-reports", frameworkId),
  },
  m83: {
    all: (s: KeyScope) => scoped(s, "m83"),
    keys: (s: KeyScope) => scoped(s, "m83", "keys"),
    requests: (s: KeyScope) => scoped(s, "m83", "requests"),
    grants: (s: KeyScope) => scoped(s, "m83", "grants"),
    breakGlass: (s: KeyScope) => scoped(s, "m83", "break-glass"),
    history: (s: KeyScope, grantId: string | null) => scoped(s, "m83", "history", grantId),
  },
  m84: {
    all: (s: KeyScope) => scoped(s, "m84"),
    status: (s: KeyScope) => scoped(s, "m84", "status"),
    update: (s: KeyScope) => scoped(s, "m84", "update"),
    backups: (s: KeyScope) => scoped(s, "m84", "backups"),
    diagnostics: (s: KeyScope) => scoped(s, "m84", "diagnostics"),
  },
  m86: {
    rolloverRuns: (s: KeyScope) => scoped(s, "m86", "rollover-runs"),
    rolloverDecisions: (s: KeyScope, runId: string | null, classGroupId: string) =>
      scoped(s, "m86", "rollover-runs", runId, "decisions", classGroupId),
    rehearsal: (s: KeyScope, runId: string | null) =>
      scoped(s, "m86", "rollover-runs", runId, "rehearsal"),
    rolloverClasses: (s: KeyScope, runId: string | null) =>
      scoped(s, "m86", "rollover-runs", runId, "classes"),
  },
  m87: {
    aidSponsors: (s: KeyScope) => scoped(s, "m87", "aid-sponsors"),
    aidProgrammes: (s: KeyScope) => scoped(s, "m87", "aid-programmes"),
    aidApplications: (s: KeyScope) => scoped(s, "m87", "aid-applications", "list"),
    aidApplication: (s: KeyScope, applicationId: string | null) =>
      scoped(s, "m87", "aid-applications", "detail", applicationId),
    aidMeansTests: (s: KeyScope, applicationId: string | null) =>
      scoped(s, "m87", "aid-means-tests", applicationId),
    aidAwards: (s: KeyScope, programmeId: string | null) =>
      scoped(s, "m87", "aid-awards", programmeId),
    aidRenewalChecks: (s: KeyScope, awardId: string | null) =>
      scoped(s, "m87", "aid-renewal-checks", awardId),
    aidDisbursements: (s: KeyScope, awardId: string | null) =>
      scoped(s, "m87", "aid-disbursements", awardId),
    aidSponsorReports: (s: KeyScope, sponsorId: string | null) =>
      scoped(s, "m87", "aid-sponsor-reports", sponsorId),
    aidEligibilityMatches: (s: KeyScope, applicationId: string | null) =>
      scoped(s, "m87", "aid-eligibility-matches", applicationId),
  },
  m88: {
    statutoryReturnPacks: (s: KeyScope) => scoped(s, "m88", "statutory-return-packs"),
    statutoryReturnRuns: (s: KeyScope, packId: string | null) =>
      scoped(s, "m88", "statutory-return-runs", "list", packId),
    statutoryReturnRun: (s: KeyScope, runId: string | null) =>
      scoped(s, "m88", "statutory-return-runs", "detail", runId),
    statutoryReturnIssues: (s: KeyScope, runId: string | null) =>
      scoped(s, "m88", "statutory-return-issues", runId),
    archiveRecords: (s: KeyScope) => scoped(s, "m88", "archive-records", "list"),
    archiveRecord: (s: KeyScope, recordId: string | null) =>
      scoped(s, "m88", "archive-records", "detail", recordId),
    archiveRecordVersions: (s: KeyScope, recordId: string | null) =>
      scoped(s, "m88", "archive-record-versions", recordId),
  },
  m89: {
    labSafetyLogEntries: (s: KeyScope) => scoped(s, "m89", "lab-safety-log-entries"),
    labRiskChecks: (s: KeyScope, roomId: string | null) =>
      scoped(s, "m89", "lab-risk-checks", roomId),
    equipmentCalibrations: (s: KeyScope, assetId: string | null) =>
      scoped(s, "m89", "equipment-calibrations", assetId),
    practicalCompetencies: (s: KeyScope) => scoped(s, "m89", "practical-competencies"),
    practicalLogEntries: (s: KeyScope, learnerId: string | null) =>
      scoped(s, "m89", "practical-log-entries", learnerId),
    practicalProgress: (s: KeyScope, learnerId: string | null) =>
      scoped(s, "m89", "practical-progress", learnerId),
  },
  m90: {
    governanceBodies: (s: KeyScope) => scoped(s, "m90", "governance-bodies"),
    governanceMeetings: (s: KeyScope, bodyId: string | null) =>
      scoped(s, "m90", "governance-meetings", "list", bodyId),
    governanceMeeting: (s: KeyScope, meetingId: string | null) =>
      scoped(s, "m90", "governance-meetings", "detail", meetingId),
    governanceResolutions: (s: KeyScope, meetingId: string | null) =>
      scoped(s, "m90", "governance-resolutions", meetingId),
    governanceMinutes: (s: KeyScope, meetingId: string | null) =>
      scoped(s, "m90", "governance-minutes", "list", meetingId),
    governanceMinutesRecord: (s: KeyScope, minutesId: string | null) =>
      scoped(s, "m90", "governance-minutes", "detail", minutesId),
    governanceMinutesAiSummaries: (s: KeyScope, minutesId: string | null) =>
      scoped(s, "m90", "governance-minutes-ai-summaries", minutesId),
    policies: (s: KeyScope) => scoped(s, "m90", "policies", "list"),
    policy: (s: KeyScope, policyId: string | null) =>
      scoped(s, "m90", "policies", "detail", policyId),
    policyVersions: (s: KeyScope, policyId: string | null) =>
      scoped(s, "m90", "policy-versions", policyId),
    policyAcknowledgements: (s: KeyScope, policyVersionId: string | null) =>
      scoped(s, "m90", "policy-acknowledgements", policyVersionId),
  },
  m91: {
    mediaItems: (s: KeyScope) => scoped(s, "m91", "media-items"),
    learnerMediaConsents: (s: KeyScope, learnerId: string | null) =>
      scoped(s, "m91", "learner-media-consents", learnerId),
    portfolios: (s: KeyScope, learnerId: string | null) =>
      scoped(s, "m91", "portfolios", "list", learnerId),
    portfolio: (s: KeyScope, portfolioId: string | null) =>
      scoped(s, "m91", "portfolios", portfolioId),
    portfolioEntries: (s: KeyScope, portfolioId: string | null) =>
      scoped(s, "m91", "portfolios", portfolioId, "entries"),
    portfolioExports: (s: KeyScope, portfolioId: string | null) =>
      scoped(s, "m91", "portfolios", portfolioId, "exports"),
  },
  m60: {
    pickups: (s: KeyScope) => scoped(s, "m60", "pickups"),
    visitorPasses: (s: KeyScope, filters: unknown) =>
      scoped(s, "m60", "visitor-passes", "list", filters),
    visitorPass: (s: KeyScope, passId: string | null) =>
      scoped(s, "m60", "visitor-passes", "detail", passId),
    gateLog: (s: KeyScope, filters: unknown) => scoped(s, "m60", "gate-log", "list", filters),
    gateLogEntry: (s: KeyScope, entryId: string | null) =>
      scoped(s, "m60", "gate-log", "detail", entryId),
    gateRestrictions: (s: KeyScope, filters: unknown) =>
      scoped(s, "m60", "gate-restrictions", "list", filters),
    gateRestriction: (s: KeyScope, restrictionId: string | null) =>
      scoped(s, "m60", "gate-restrictions", "detail", restrictionId),
  },
  m85: {
    events: (s: KeyScope, filters: unknown) => scoped(s, "m85", "events", "list", filters),
    event: (s: KeyScope, eventId: string | null) => scoped(s, "m85", "events", "detail", eventId),
    broadcasts: (s: KeyScope, eventId: string | null) => scoped(s, "m85", "broadcasts", eventId),
    musterEntries: (s: KeyScope, filters: unknown) => scoped(s, "m85", "muster-entries", filters),
    reunifications: (s: KeyScope, filters: unknown) => scoped(s, "m85", "reunifications", filters),
    crisisLog: (s: KeyScope, eventId: string | null) => scoped(s, "m85", "crisis-log", eventId),
    aiDrafts: (s: KeyScope, filters: unknown) => scoped(s, "m85", "ai-drafts", "list", filters),
    aiDraft: (s: KeyScope, draftId: string | null) =>
      scoped(s, "m85", "ai-drafts", "detail", draftId),
  },
  m61: {
    clinicVisits: (s: KeyScope, filters: unknown) =>
      scoped(s, "m61", "clinic-visits", "list", filters),
    clinicVisit: (s: KeyScope, visitId: string | null) =>
      scoped(s, "m61", "clinic-visits", "detail", visitId),
    allergies: (s: KeyScope, filters: unknown) => scoped(s, "m61", "allergies", filters),
    immunisations: (s: KeyScope, learnerId: string | null) =>
      scoped(s, "m61", "immunisations", learnerId),
    incidents: (s: KeyScope, filters: unknown) => scoped(s, "m61", "incidents", "list", filters),
    incident: (s: KeyScope, incidentId: string | null) =>
      scoped(s, "m61", "incidents", "detail", incidentId),
    medicationOrders: (s: KeyScope, filters: unknown) =>
      scoped(s, "m61", "medication-orders", filters),
    medicationAdministrations: (s: KeyScope, orderId: string | null) =>
      scoped(s, "m61", "medication-administrations", orderId),
  },
  m62: {
    behaviourPoints: (s: KeyScope, filters: unknown) =>
      scoped(s, "m62", "behaviour-points", filters),
    behaviourIncidents: (s: KeyScope, filters: unknown) =>
      scoped(s, "m62", "behaviour-incidents", "list", filters),
    behaviourIncident: (s: KeyScope, incidentId: string | null) =>
      scoped(s, "m62", "behaviour-incidents", "detail", incidentId),
    counsellingSessions: (s: KeyScope, learnerId: string | null) =>
      scoped(s, "m62", "counselling-sessions", learnerId),
    safeguardingCases: (s: KeyScope, filters: unknown) =>
      scoped(s, "m62", "safeguarding-cases", "list", filters),
    safeguardingCase: (s: KeyScope, caseId: string | null) =>
      scoped(s, "m62", "safeguarding-cases", "detail", caseId),
    chronology: (s: KeyScope, caseId: string | null) =>
      scoped(s, "m62", "safeguarding-cases", "chronology", caseId),
    riskSignals: (s: KeyScope, filters: unknown) => scoped(s, "m62", "risk-signals", filters),
    riskSignalSetting: (s: KeyScope) => scoped(s, "m62", "risk-signal-setting"),
  },
  m56: {
    campusCards: (s: KeyScope, filters: unknown) => scoped(s, "m56", "campus-cards", filters),
    wallets: (s: KeyScope, filters: unknown) => scoped(s, "m56", "wallets", "list", filters),
    wallet: (s: KeyScope, walletId: string | null) =>
      scoped(s, "m56", "wallets", "detail", walletId),
    walletEntries: (s: KeyScope, walletId: string | null, filters: unknown) =>
      scoped(s, "m56", "wallets", walletId, "entries", filters),
    topUps: (s: KeyScope, walletId: string | null, filters: unknown) =>
      scoped(s, "m56", "wallets", walletId, "top-ups", filters),
    spendingLimit: (s: KeyScope, walletId: string | null) =>
      scoped(s, "m56", "wallets", walletId, "spending-limit"),
    accessTaps: (s: KeyScope, filters: unknown) => scoped(s, "m56", "access-taps", filters),
  },
  m52: {
    source: (s: KeyScope, id: string) => scoped(s, "m52", "sources", id),
    map: (s: KeyScope) => scoped(s, "m52", "map"),
    path: (s: KeyScope, tripId: string) => scoped(s, "m52", "path", tripId),
    phones: (s: KeyScope) => scoped(s, "m52", "phones"),
    manifest: (s: KeyScope, id: string, manager: boolean) =>
      scoped(s, "m52", "manifest", id, manager),
    pickups: (s: KeyScope) => scoped(s, "m52", "pickups"),
    messages: (s: KeyScope, page: number) => scoped(s, "m52", "messages", page),
    clearance: (s: KeyScope, id: string) => scoped(s, "m52", "clearance", id),
    arrivals: (s: KeyScope, id: string) => scoped(s, "m52", "arrivals", id),
    reports: (s: KeyScope) => scoped(s, "m52", "crew"),
    leader: (s: KeyScope, id: string | null) => scoped(s, "m52", "leader", id),
    reviews: (s: KeyScope, id: string) => scoped(s, "m52", "reviews", id),
    lists: (s: KeyScope) => scoped(s, "m52", "lists"),
    duties: (s: KeyScope) => scoped(s, "m52", "duties"),
    duty: (s: KeyScope, id: string | null) => scoped(s, "m52", "duty", id),
    routes: (s: KeyScope, filters: unknown) => scoped(s, "m52", "routes", filters),
    vehicles: (s: KeyScope, filters: unknown) => scoped(s, "m52", "vehicles", filters),
    trips: (s: KeyScope, filters: unknown) => scoped(s, "m52", "trips", filters),
    positions: (s: KeyScope, tripId: string | null) => scoped(s, "m52", "positions", tripId),
    stopAssignments: (s: KeyScope, filters: unknown) =>
      scoped(s, "m52", "stop-assignments", filters),
    boardingScans: (s: KeyScope, filters: unknown) => scoped(s, "m52", "boarding-scans", filters),
    delayAlerts: (s: KeyScope, filters: unknown) => scoped(s, "m52", "delay-alerts", filters),
    driverAssignments: (s: KeyScope, filters: unknown) =>
      scoped(s, "m52", "driver-assignments", filters),
    routeSuggestions: (s: KeyScope, filters: unknown) =>
      scoped(s, "m52", "route-suggestions", filters),
  },
  m53: {
    blocks: (s: KeyScope, filters: unknown) => scoped(s, "m53", "hostel-blocks", filters),
    rooms: (s: KeyScope, filters: unknown) => scoped(s, "m53", "hostel-rooms", filters),
    bedAllocations: (s: KeyScope, filters: unknown) => scoped(s, "m53", "bed-allocations", filters),
    rollCalls: (s: KeyScope, filters: unknown) => scoped(s, "m53", "roll-calls", filters),
    rollCallMarks: (s: KeyScope, rollCallId: string | null) =>
      scoped(s, "m53", "roll-calls", rollCallId, "marks"),
    outPasses: (s: KeyScope, filters: unknown) => scoped(s, "m53", "out-passes", filters),
    messSubscriptions: (s: KeyScope, filters: unknown) =>
      scoped(s, "m53", "mess-subscriptions", filters),
    allocationSuggestions: (s: KeyScope, filters: unknown) =>
      scoped(s, "m53", "allocation-suggestions", filters),
  },
  m70: {
    alumni: (s: KeyScope, filters: unknown) => scoped(s, "m70", "alumni", filters),
    alumniEvents: (s: KeyScope, filters: unknown) => scoped(s, "m70", "alumni-events", filters),
    endowmentFunds: (s: KeyScope) => scoped(s, "m70", "endowment-funds"),
    campaigns: (s: KeyScope, filters: unknown) => scoped(s, "m70", "campaigns", filters),
    donations: (s: KeyScope, filters: unknown) => scoped(s, "m70", "donations", filters),
    donorSegments: (s: KeyScope, filters: unknown) => scoped(s, "m70", "donor-segments", filters),
    appealDrafts: (s: KeyScope, filters: unknown) => scoped(s, "m70", "appeal-drafts", filters),
  },
  m69: {
    internationalProfiles: (s: KeyScope, filters: unknown) =>
      scoped(s, "m69", "international-profiles", filters),
    internationalProfile: (s: KeyScope, id: string) =>
      scoped(s, "m69", "international-profile", id),
    visaRecords: (s: KeyScope, filters: unknown) => scoped(s, "m69", "visa-records", filters),
    exchangeAgreements: (s: KeyScope, filters: unknown) =>
      scoped(s, "m69", "exchange-agreements", filters),
    exchangeEnrolments: (s: KeyScope, filters: unknown) =>
      scoped(s, "m69", "exchange-enrolments", filters),
    creditTransfers: (s: KeyScope, filters: unknown) =>
      scoped(s, "m69", "credit-transfers", filters),
    mobilityChecklists: (s: KeyScope, filters: unknown) =>
      scoped(s, "m69", "mobility-checklists", filters),
  },
  m68: {
    internships: (s: KeyScope, filters: unknown) => scoped(s, "m68", "internships", filters),
    internshipHours: (s: KeyScope, internshipId: string | null) =>
      scoped(s, "m68", "internship-hours", internshipId),
    logbookEntries: (s: KeyScope, filters: unknown) => scoped(s, "m68", "logbook-entries", filters),
    employerReviews: (s: KeyScope, filters: unknown) =>
      scoped(s, "m68", "employer-reviews", filters),
    logbookSummaries: (s: KeyScope, filters: unknown) =>
      scoped(s, "m68", "logbook-summaries", filters),
  },
  m67: {
    recruiters: (s: KeyScope, filters: unknown) => scoped(s, "m67", "recruiters", filters),
    placementDrives: (s: KeyScope, filters: unknown) =>
      scoped(s, "m67", "placement-drives", filters),
    placementApplications: (s: KeyScope, filters: unknown) =>
      scoped(s, "m67", "placement-applications", filters),
    placementOffers: (s: KeyScope, filters: unknown) =>
      scoped(s, "m67", "placement-offers", filters),
    guidanceSessions: (s: KeyScope, filters: unknown) =>
      scoped(s, "m67", "guidance-sessions", filters),
    resumeReviews: (s: KeyScope, filters: unknown) => scoped(s, "m67", "resume-reviews", filters),
    jobMatches: (s: KeyScope, filters: unknown) => scoped(s, "m67", "job-matches", filters),
  },
  m66: {
    trips: (s: KeyScope, filters: unknown) => scoped(s, "m66", "trips", filters),
    tripVersions: (s: KeyScope, filters: unknown) => scoped(s, "m66", "trip-versions", filters),
    riskAssessments: (s: KeyScope, filters: unknown) =>
      scoped(s, "m66", "risk-assessments", filters),
    tripConsents: (s: KeyScope, filters: unknown) => scoped(s, "m66", "trip-consents", filters),
    tripPayments: (s: KeyScope, filters: unknown) => scoped(s, "m66", "trip-payments", filters),
    tripRefunds: (s: KeyScope, filters: unknown) => scoped(s, "m66", "trip-refunds", filters),
    tripRollCalls: (s: KeyScope, filters: unknown) => scoped(s, "m66", "trip-roll-calls", filters),
    tripAiDrafts: (s: KeyScope, filters: unknown) => scoped(s, "m66", "trip-ai-drafts", filters),
    tripMedicalSummaries: (s: KeyScope, filters: unknown) =>
      scoped(s, "m66", "trip-medical-summaries", filters),
    tripJourney: (s: KeyScope, tripId: string) => scoped(s, "m66", "trip-journey", tripId),
    tripJourneyExceptions: (s: KeyScope, tripId: string) =>
      scoped(s, "m66", "trip-journey-exceptions", tripId),
    tripGroups: (s: KeyScope, tripId: string) => scoped(s, "m66", "trip-groups", tripId),
    tripStays: (s: KeyScope, tripId: string) => scoped(s, "m66", "trip-stays", tripId),
    tripMovements: (s: KeyScope, tripId: string) => scoped(s, "m66", "trip-movements", tripId),
    tripReadiness: (s: KeyScope, tripId: string) => scoped(s, "m66", "trip-readiness", tripId),
    tripMessages: (s: KeyScope, tripId: string) => scoped(s, "m66", "trip-messages", tripId),
    tripTravel: (s: KeyScope, tripId: string) => scoped(s, "m66", "trip-travel", tripId),
    tripHiredContacts: (s: KeyScope, tripId: string) =>
      scoped(s, "m66", "trip-hired-contacts", tripId),
    tripDriverSheet: (s: KeyScope, tripId: string, busId: string) =>
      scoped(s, "m66", "trip-driver-sheet", tripId, busId),
    occasionPrefill: (s: KeyScope, kind: string, sourceId: string) =>
      scoped(s, "m66", "occasion-prefill", kind, sourceId),
    occasionSync: (s: KeyScope, tripId: string) => scoped(s, "m66", "occasion-sync", tripId),
    studentBusList: (s: KeyScope, tripId: string, busId: string) =>
      scoped(s, "m66", "student-bus-list", tripId, busId),
  },
  m65: {
    sportTeams: (s: KeyScope, filters: unknown) => scoped(s, "m65", "sport-teams", filters),
    sportFixtures: (s: KeyScope, filters: unknown) => scoped(s, "m65", "sport-fixtures", filters),
    matchContributions: (s: KeyScope, filters: unknown) =>
      scoped(s, "m65", "match-contributions", filters),
    trainingSessions: (s: KeyScope, filters: unknown) =>
      scoped(s, "m65", "training-sessions", filters),
    trainingAttendance: (s: KeyScope, filters: unknown) =>
      scoped(s, "m65", "training-attendance", filters),
    fitnessRecords: (s: KeyScope, filters: unknown) => scoped(s, "m65", "fitness-records", filters),
  },
  m64: {
    campusEvents: (s: KeyScope, filters: unknown) => scoped(s, "m64", "campus-events", filters),
    clubs: (s: KeyScope, filters: unknown) => scoped(s, "m64", "clubs", filters),
    clubMemberships: (s: KeyScope, filters: unknown) =>
      scoped(s, "m64", "club-memberships", filters),
    eventRegistrations: (s: KeyScope, filters: unknown) =>
      scoped(s, "m64", "event-registrations", filters),
    houses: (s: KeyScope, filters: unknown) => scoped(s, "m64", "houses", filters),
    housePoints: (s: KeyScope, filters: unknown) => scoped(s, "m64", "house-points", filters),
    eventPlanDrafts: (s: KeyScope, filters: unknown) =>
      scoped(s, "m64", "event-plan-drafts", filters),
  },
  m54: {
    menuItems: (s: KeyScope, filters: unknown) => scoped(s, "m54", "menu-items", filters),
    dailyMenus: (s: KeyScope, filters: unknown) => scoped(s, "m54", "daily-menus", "list", filters),
    dailyMenu: (s: KeyScope, id: string | null) => scoped(s, "m54", "daily-menus", "detail", id),
    mealPlans: (s: KeyScope, filters: unknown) => scoped(s, "m54", "meal-plans", filters),
    preOrders: (s: KeyScope, filters: unknown) => scoped(s, "m54", "pre-orders", filters),
    posSales: (s: KeyScope, filters: unknown) => scoped(s, "m54", "pos-sales", filters),
    posSaleRefunds: (s: KeyScope) => scoped(s, "m54", "pos-sale-refunds"),
    demandForecasts: (s: KeyScope, filters: unknown) =>
      scoped(s, "m54", "demand-forecasts", filters),
  },
  m55: {
    products: (s: KeyScope, filters: unknown) => scoped(s, "m55", "products", filters),
    variants: (s: KeyScope, productId: string | null) => scoped(s, "m55", "variants", productId),
    orders: (s: KeyScope, filters: unknown) => scoped(s, "m55", "orders", "list", filters),
    order: (s: KeyScope, id: string | null) => scoped(s, "m55", "orders", "detail", id),
    sales: (s: KeyScope, filters: unknown) => scoped(s, "m55", "sales", filters),
    restockSuggestions: (s: KeyScope, filters: unknown) =>
      scoped(s, "m55", "restock-suggestions", filters),
  },
  m73: {
    kpis: (s: KeyScope, filters: unknown) => scoped(s, "m73", "kpis", filters),
    comparisonSuggestions: (s: KeyScope, filters: unknown) =>
      scoped(s, "m73", "comparison-suggestions", filters),
    catalogueItems: (s: KeyScope, filters: unknown) => scoped(s, "m73", "catalogue-items", filters),
    catalogueAdoptions: (s: KeyScope, filters: unknown) =>
      scoped(s, "m73", "catalogue-adoptions", filters),
    settings: (s: KeyScope) => scoped(s, "m73", "settings"),
    settingOverrides: (s: KeyScope, filters: unknown) =>
      scoped(s, "m73", "setting-overrides", filters),
    franchiseAgreements: (s: KeyScope, filters: unknown) =>
      scoped(s, "m73", "franchise-agreements", filters),
    royaltyStatements: (s: KeyScope, filters: unknown) =>
      scoped(s, "m73", "royalty-statements", filters),
  },
  m74: {
    datasets: (s: KeyScope) => scoped(s, "m74", "datasets"),
    reports: (s: KeyScope, filters: unknown) => scoped(s, "m74", "reports", filters),
    dashboards: (s: KeyScope) => scoped(s, "m74", "dashboards"),
    runs: (s: KeyScope, filters: unknown) => scoped(s, "m74", "runs", filters),
    schedules: (s: KeyScope, filters: unknown) => scoped(s, "m74", "schedules", filters),
    drafts: (s: KeyScope, filters: unknown) => scoped(s, "m74", "drafts", filters),
    audience: (s: KeyScope) => scoped(s, "m74", "audience"),
  },
  m75: {
    setup: (s: KeyScope, id: string) => scoped(s, "m75", "setup", id),
    connections: (s: KeyScope, filters: unknown) => scoped(s, "m75", "connections", filters),
    syncJobs: (s: KeyScope, filters: unknown) => scoped(s, "m75", "sync-jobs", filters),
    mappingSets: (s: KeyScope, filters: unknown) => scoped(s, "m75", "mapping-sets", filters),
    mappingSuggestions: (s: KeyScope, filters: unknown) =>
      scoped(s, "m75", "mapping-suggestions", filters),
    apiClients: (s: KeyScope, filters: unknown) => scoped(s, "m75", "api-clients", filters),
    apiClientScopes: (s: KeyScope) => scoped(s, "m75", "api-client-scopes"),
    webhooks: (s: KeyScope, filters: unknown) => scoped(s, "m75", "webhooks", filters),
    webhookDeliveries: (s: KeyScope, filters: unknown) =>
      scoped(s, "m75", "webhook-deliveries", filters),
  },
  m76: {
    extensions: (s: KeyScope, filters: unknown) => scoped(s, "m76", "extensions", filters),
    versions: (s: KeyScope, filters: unknown) => scoped(s, "m76", "versions", filters),
    reviews: (s: KeyScope, filters: unknown) => scoped(s, "m76", "reviews", filters),
    installs: (s: KeyScope, filters: unknown) => scoped(s, "m76", "installs", filters),
  },
  m77: {
    profiles: (s: KeyScope, filters: unknown) => scoped(s, "m77", "profiles", filters),
    builds: (s: KeyScope, filters: unknown) => scoped(s, "m77", "builds", filters),
    listings: (s: KeyScope, filters: unknown) => scoped(s, "m77", "listings", filters),
    releases: (s: KeyScope, filters: unknown) => scoped(s, "m77", "releases", filters),
    signingKeys: (s: KeyScope, filters: unknown) => scoped(s, "m77", "signing-keys", filters),
  },
  m78: {
    sites: (s: KeyScope, filters: unknown) => scoped(s, "m78", "sites", filters),
    pages: (s: KeyScope, filters: unknown) => scoped(s, "m78", "pages", filters),
    drafts: (s: KeyScope, filters: unknown) => scoped(s, "m78", "drafts", filters),
  },
  m79: {
    nodes: (s: KeyScope, filters: unknown) => scoped(s, "m79", "nodes", filters),
    health: (s: KeyScope, filters: unknown) => scoped(s, "m79", "health", filters),
    enrolments: (s: KeyScope, filters: unknown) => scoped(s, "m79", "enrolments", filters),
    conflicts: (s: KeyScope, filters: unknown) => scoped(s, "m79", "conflicts", filters),
  },
  m92: {
    recorders: (s: KeyScope) => scoped(s, "m92", "recorders"),
    cameras: (s: KeyScope) => scoped(s, "m92", "cameras"),
    places: (s: KeyScope) => scoped(s, "m92", "places"),
    problems: (s: KeyScope) => scoped(s, "m92", "problems"),
    viewers: (s: KeyScope) => scoped(s, "m92", "viewers"),
    viewerChoices: (s: KeyScope) => scoped(s, "m92", "viewer-choices"),
    notice: (s: KeyScope) => scoped(s, "m92", "notice"),
    access: (s: KeyScope) => scoped(s, "m92", "access"),
    viewings: (s: KeyScope) => scoped(s, "m92", "viewings"),
    incidents: (s: KeyScope) => scoped(s, "m92", "incidents"),
  },
  m80: {
    reader: (s: KeyScope, kind: string) => scoped(s, "m80", "reader", kind),
    devices: (s: KeyScope, filters: unknown) => scoped(s, "m80", "devices", filters),
    identities: (s: KeyScope, filters: unknown) => scoped(s, "m80", "identities", filters),
    readings: (s: KeyScope, filters: unknown) => scoped(s, "m80", "readings", filters),
    meters: (s: KeyScope) => scoped(s, "m80", "meters"),
    edgeNodes: (s: KeyScope) => scoped(s, "m80", "edge-nodes"),
    accessEvents: (s: KeyScope, filters: unknown) => scoped(s, "m80", "access-events", filters),
    energySuggestions: (s: KeyScope, filters: unknown) =>
      scoped(s, "m80", "energy-suggestions", filters),
  },
  m81: {
    records: (s: KeyScope, filters: unknown) => scoped(s, "m81", "records", filters),
    factors: (s: KeyScope, filters: unknown) => scoped(s, "m81", "factors", filters),
    reports: (s: KeyScope, filters: unknown) => scoped(s, "m81", "reports", filters),
    drafts: (s: KeyScope, filters: unknown) => scoped(s, "m81", "drafts", filters),
  },
  m82: {
    status: (): QueryKey => ["public", "m82", "status"],
    incidents: (filters: unknown): QueryKey => ["public", "m82", "incidents", filters],
    certifications: (): QueryKey => ["public", "m82", "certifications"],
    subProcessors: (): QueryKey => ["public", "m82", "sub-processors"],
    residencyReport: (s: KeyScope) => scoped(s, "m82", "residency-report"),
  },
  m07: {
    templates: (s: KeyScope) => scoped(s, "m07", "templates"),
    deliveries: (s: KeyScope, page: number, pageSize: number, filters: unknown) =>
      scoped(s, "m07", "deliveries", page, pageSize, filters),
    preferences: (s: KeyScope) => scoped(s, "m07", "preferences"),
  },
  m05: {
    plan: (s: KeyScope) => scoped(s, "m05", "plan"),
    entitlements: (s: KeyScope) => scoped(s, "m05", "entitlements"),
    usage: (s: KeyScope) => scoped(s, "m05", "usage"),
  },
} as const;
