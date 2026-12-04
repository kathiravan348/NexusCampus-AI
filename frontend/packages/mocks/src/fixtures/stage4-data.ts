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
  ACCOMMODATIONS,
  GOAL_PROGRESS,
  SUPPORT_GOALS,
  SUPPORT_PLANS,
  SUPPORT_SESSIONS,
} from "./inclusion";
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
    mediaItems: MEDIA_ITEMS,
    portfolios: PORTFOLIOS,
    portfolioEntries: PORTFOLIO_ENTRIES,
  };
}
