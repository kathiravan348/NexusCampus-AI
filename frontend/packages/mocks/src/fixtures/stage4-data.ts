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
import { ONLINE_TESTS, QUESTION_BANKS, QUESTION_ITEMS } from "./question-tests";
import { ITEM_STATISTICS, TEST_ATTEMPTS, TEST_RESPONSES } from "./question-tests-attempts";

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
  };
}
