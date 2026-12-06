import {
  AI_MARKING_SUGGESTIONS,
  ASSIGNMENTS,
  ASSIGNMENT_SUBMISSIONS,
  ORIGINALITY_SIGNALS,
  PEER_REVIEWS,
  SUBMISSION_FEEDBACK,
} from "./assignments";
import { CONTENT_ASSETS, CONTENT_ATTEMPTS, CONTENT_ITEMS } from "./content";
import {
  COURSE_ITEMS,
  COURSE_MODULES,
  COURSE_PROGRESS,
  COURSE_SPACES,
  DISCUSSION_POSTS,
  DISCUSSION_THREADS,
} from "./courses";
import {
  CREDENTIAL_TEMPLATES,
  CREDENTIAL_VERIFICATIONS,
  HIDDEN_CREDENTIAL_IDS,
  ISSUED_CREDENTIALS,
} from "./credentials";
import {
  COVERAGE_ENTRIES,
  LESSON_PLANS,
  OUTCOME_FRAMEWORKS,
  OUTCOME_MAPPINGS,
  OUTCOMES,
  SYLLABUS_UNITS,
} from "./curriculum";
import { ENGAGEMENT_SNAPSHOTS, INTERVENTIONS, RISK_SCORES } from "./early-warning";
import {
  DAY_SUMMARIES,
  DIARY_ENTRIES,
  MILESTONE_PROGRESS,
  OBSERVATIONS,
  PICKUP_CHECKS,
  RATIO_SNAPSHOTS,
} from "./early-years";
import {
  DEGREE_AUDITS,
  ELECTIVE_REGISTRATIONS,
  PATH_ADVICE,
  PROGRAM_REQUIREMENTS,
  REGISTRATION_WINDOWS,
  THESES,
} from "./higher-ed";
import {
  ACCOMMODATIONS,
  GOAL_PROGRESS,
  SUPPORT_GOALS,
  SUPPORT_PLANS,
  SUPPORT_SESSIONS,
} from "./inclusion";
import {
  CATALOGUE_RECORDS,
  LIBRARY_COPIES,
  LIBRARY_FINES,
  LIBRARY_HOLDS,
  LIBRARY_LOANS,
  READING_RECOMMENDATIONS,
} from "./library";
import { LIVE_JOINS, LIVE_RECORDINGS, LIVE_SESSIONS, LIVE_SUMMARIES } from "./live-classes";
import {
  LEARNER_MEDIA_CONSENTS,
  MEDIA_ITEMS,
  MEDIA_SHARING_CONSENTS,
  PORTFOLIO_ENTRIES,
  PORTFOLIOS,
} from "./portfolios";
import {
  PROCTORING_FLAGS,
  PROCTORING_SESSIONS,
  PROCTORING_SETTINGS,
  RECORDING_SEGMENTS,
} from "./proctoring";
import { ONLINE_TESTS, QUESTION_BANKS, QUESTION_ITEMS } from "./question-tests";
import { ITEM_STATISTICS, TEST_ATTEMPTS, TEST_RESPONSES } from "./question-tests-attempts";
import {
  CATALOGUE_COURSES,
  CLASS_SESSIONS,
  HARMONY_PRACTICE_MEDIA,
  LEVEL_EXAMS,
  PACK_PURCHASES,
  PRACTICE_FEEDBACK,
  SESSION_BOOKINGS,
  SESSION_PACKS,
} from "./session-courses";
import {
  AFFILIATE_CONVERSIONS,
  AFFILIATES,
  COUPONS,
  STORE_ORDERS,
  STORE_PRODUCTS,
  STORE_SUBSCRIPTIONS,
} from "./store";
import { FACULTY_RESULT_VIEWER_PROFILE_IDS, SURVEY_RESPONSES, SURVEYS } from "./surveys";
import { DOUBT_ANSWERS, DOUBTS, TEST_RANKS, TEST_SERIES_ROWS, WEAK_TOPIC_PLANS } from "./test-prep";
import {
  LEARNING_PATHS,
  MASTERY_RECORDS,
  TUTOR_MESSAGES,
  TUTOR_SESSIONS,
  TUTOR_SETTINGS,
} from "./tutor";

/** The Stage 4 mock rows for the backend seed (D122). Nested fields retain their contract shape. */
export function stage4Fixtures() {
  return {
    outcomeFrameworks: OUTCOME_FRAMEWORKS,
    outcomes: OUTCOMES,
    outcomeMappings: OUTCOME_MAPPINGS,
    syllabusUnits: SYLLABUS_UNITS,
    lessonPlans: LESSON_PLANS,
    coverageEntries: COVERAGE_ENTRIES,
    courseSpaces: COURSE_SPACES,
    courseModules: COURSE_MODULES,
    courseItems: COURSE_ITEMS,
    courseProgress: COURSE_PROGRESS,
    discussionThreads: DISCUSSION_THREADS,
    discussionPosts: DISCUSSION_POSTS,
    contentAssets: CONTENT_ASSETS,
    contentItems: CONTENT_ITEMS,
    contentAttempts: CONTENT_ATTEMPTS,
    assignments: ASSIGNMENTS,
    assignmentSubmissions: ASSIGNMENT_SUBMISSIONS,
    submissionFeedback: SUBMISSION_FEEDBACK,
    aiMarkingSuggestions: AI_MARKING_SUGGESTIONS,
    peerReviews: PEER_REVIEWS,
    originalitySignals: ORIGINALITY_SIGNALS,
    questionBanks: QUESTION_BANKS,
    questionItems: QUESTION_ITEMS,
    onlineTests: ONLINE_TESTS,
    testAttempts: TEST_ATTEMPTS,
    testResponses: TEST_RESPONSES,
    itemStatistics: ITEM_STATISTICS,
    proctoringSettings: PROCTORING_SETTINGS,
    proctoringSessions: PROCTORING_SESSIONS,
    recordingSegments: RECORDING_SEGMENTS,
    proctoringFlags: PROCTORING_FLAGS,
    masteryRecords: MASTERY_RECORDS,
    learningPaths: LEARNING_PATHS,
    tutorSettings: TUTOR_SETTINGS,
    tutorSessions: TUTOR_SESSIONS,
    tutorMessages: TUTOR_MESSAGES,
    liveSessions: LIVE_SESSIONS,
    liveJoins: LIVE_JOINS,
    liveRecordings: LIVE_RECORDINGS,
    liveSummaries: LIVE_SUMMARIES,
    diaryEntries: DIARY_ENTRIES,
    observations: OBSERVATIONS,
    milestoneProgress: MILESTONE_PROGRESS,
    pickupChecks: PICKUP_CHECKS,
    ratioSnapshots: RATIO_SNAPSHOTS,
    daySummaries: DAY_SUMMARIES,
    supportPlans: SUPPORT_PLANS,
    supportGoals: SUPPORT_GOALS,
    supportAccommodations: ACCOMMODATIONS,
    supportSessions: SUPPORT_SESSIONS,
    supportGoalProgress: GOAL_PROGRESS,
    engagementSnapshots: ENGAGEMENT_SNAPSHOTS,
    riskScores: RISK_SCORES,
    interventions: INTERVENTIONS,
    mediaSharingConsents: MEDIA_SHARING_CONSENTS,
    learnerMediaConsents: LEARNER_MEDIA_CONSENTS,
    mediaItems: [...MEDIA_ITEMS, ...HARMONY_PRACTICE_MEDIA],
    portfolios: PORTFOLIOS,
    portfolioEntries: PORTFOLIO_ENTRIES,
    catalogueRecords: CATALOGUE_RECORDS,
    libraryCopies: LIBRARY_COPIES,
    loans: LIBRARY_LOANS,
    holds: LIBRARY_HOLDS,
    libraryFines: LIBRARY_FINES,
    readingRecommendations: READING_RECOMMENDATIONS,
    testSeries: TEST_SERIES_ROWS,
    testRanks: TEST_RANKS,
    doubts: DOUBTS,
    doubtAnswers: DOUBT_ANSWERS,
    weakTopicPlans: WEAK_TOPIC_PLANS,
    catalogueCourses: CATALOGUE_COURSES,
    sessionPacks: SESSION_PACKS,
    packPurchases: PACK_PURCHASES,
    classSessions: CLASS_SESSIONS,
    sessionBookings: SESSION_BOOKINGS,
    levelExams: LEVEL_EXAMS,
    practiceFeedback: PRACTICE_FEEDBACK,
    programRequirements: PROGRAM_REQUIREMENTS,
    registrationWindows: REGISTRATION_WINDOWS,
    electiveRegistrations: ELECTIVE_REGISTRATIONS,
    degreeAudits: DEGREE_AUDITS,
    theses: THESES,
    pathAdvice: PATH_ADVICE,
    storeProducts: STORE_PRODUCTS,
    coupons: COUPONS,
    affiliates: AFFILIATES,
    storeOrders: STORE_ORDERS,
    storeSubscriptions: STORE_SUBSCRIPTIONS,
    affiliateConversions: AFFILIATE_CONVERSIONS,
    surveys: SURVEYS.map((survey) => ({
      ...survey,
      resultViewerProfileIds: FACULTY_RESULT_VIEWER_PROFILE_IDS[survey.id] ?? [],
    })),
    surveyResponses: SURVEY_RESPONSES,
    credentialTemplates: CREDENTIAL_TEMPLATES,
    issuedCredentials: ISSUED_CREDENTIALS.map((credential) => {
      const template = CREDENTIAL_TEMPLATES.find(
        ({ id, tenantId }) => id === credential.templateId && tenantId === credential.tenantId,
      );
      if (!template) throw new Error("Issued demo credential template is missing");
      return {
        ...credential,
        institutionId: template.institutionId,
        proofType: credential.proof?.type ?? null,
        proofVerificationMethod: credential.proof?.verificationMethod ?? null,
        proofCreated: credential.proof?.created ?? null,
        signature: null,
      };
    }),
    credentialHidden: HIDDEN_CREDENTIAL_IDS.map((credentialId) => {
      const credential = ISSUED_CREDENTIALS.find(({ id }) => id === credentialId);
      if (!credential) throw new Error("Hidden demo credential is missing");
      return { credentialId, tenantId: credential.tenantId, learnerId: credential.learnerId };
    }),
    credentialVerifications: CREDENTIAL_VERIFICATIONS.filter(
      ({ result }) => result !== "not_found",
    ).map((verification) => {
      const credential = ISSUED_CREDENTIALS.find(
        ({ verificationCode }) => verificationCode === verification.verificationCode,
      );
      if (!credential) throw new Error("Verified demo credential is missing");
      return { ...verification, tenantId: credential.tenantId };
    }),
  };
}
