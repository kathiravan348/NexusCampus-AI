import type { CourseSpace } from "@nexus/contracts";
import { tenantDate } from "../context";
import { mockDb } from "../db";
import { figure, rows, type Ctx, type Dashboard, type Found } from "./figures-parts";
import { allowedAt } from "./m02Granting";
import { count } from "./module-figures-core";
import { classesAt, learnersAt } from "./places";

/** The backend's `m28/module_teaching.py`: courses, homework, tests, the library and early years. */
const WEEK_MS = 7 * 86_400_000;
const [COURSES, HOMEWORK, TESTS] = [
  "/teaching/courses",
  "/teaching/assignments",
  "/teaching/tests",
] as const;
const [LIBRARY, EARLY] = ["/teaching/library", "/teaching/early-years"] as const;
const DESK = "m39.circulation.manage";
const DIARY = "m37.diary.record";

/** Course spaces the viewer teaches, and with `manage` those at a place of that right. */
function spaces(ctx: Ctx, manage: string): CourseSpace[] {
  const { viewer, staffIds } = ctx;
  const all = rows(ctx, mockDb.courseSpaces);
  const teaches = (row: CourseSpace) => row.staffProfileIds.some((id) => staffIds.has(id));
  if (!viewer.permissions.has(manage)) {
    return all.filter((row) => row.status === "published" && teaches(row));
  }
  const classes = classesAt(viewer, manage);
  return all.filter(
    (row) =>
      teaches(row) ||
      (row.classGroupIds.length === 0
        ? allowedAt(viewer, manage, row.institutionId, null)
        : row.classGroupIds.some((id) => classes.has(id))),
  );
}
const spaceIds = (ctx: Ctx, manage: string) => new Set(spaces(ctx, manage).map((row) => row.id));

const courses =
  (status: CourseSpace["status"]) =>
  (ctx: Ctx): Found =>
    count(spaces(ctx, "m30.course.manage").filter((row) => row.status === status));

function discussions(ctx: Ctx): Found {
  const here = spaceIds(ctx, "m30.course.manage");
  const since = Date.now() - WEEK_MS;
  return count(
    rows(ctx, mockDb.discussionThreads).filter(
      (row) =>
        here.has(row.courseSpaceId) &&
        row.lastPostAt !== null &&
        Date.parse(row.lastPostAt) > since,
    ),
  );
}

function homework(ctx: Ctx, from: "open" | "due"): Found {
  const here = spaceIds(ctx, "m32.assignment.manage");
  const now = Date.now();
  const published = rows(ctx, mockDb.assignments).filter(
    (row) =>
      row.status === "published" && Date.parse(row.openAt) <= now && here.has(row.courseSpaceId),
  );
  return count(
    published.filter((row) => {
      const due = Date.parse(row.dueAt);
      return from === "open"
        ? Date.parse(row.lateUntil ?? row.dueAt) >= now
        : due >= now && due <= now + WEEK_MS;
    }),
  );
}

function homeworkToMark(ctx: Ctx): Found {
  const spacesHere = spaceIds(ctx, "m32.assignment.manage");
  const here = new Set(
    rows(ctx, mockDb.assignments)
      .filter((row) => row.status === "published" || row.status === "closed")
      .filter((row) => spacesHere.has(row.courseSpaceId))
      .map((row) => row.id),
  );
  const marked = new Set(rows(ctx, mockDb.submissionFeedback).map((row) => row.submissionId));
  return count(
    rows(ctx, mockDb.assignmentSubmissions).filter(
      (row) =>
        (row.status === "submitted" || row.status === "late") &&
        here.has(row.assignmentId) &&
        !marked.has(row.id),
    ),
  );
}

function tests(ctx: Ctx, when: "open" | "soon"): Found {
  const here = spaceIds(ctx, "m33.test.manage");
  const now = Date.now();
  return count(
    rows(ctx, mockDb.onlineTests)
      .filter((row) => row.status === "scheduled" || row.status === "open")
      .filter((row) => row.courseSpaceId !== null && here.has(row.courseSpaceId))
      .filter((row) => {
        const opens = Date.parse(row.opensAt);
        return when === "open"
          ? opens <= now && Date.parse(row.closesAt) > now
          : opens > now && opens <= now + WEEK_MS;
      }),
  );
}

function testsToMark(ctx: Ctx, right: string): Found {
  const spacesHere = spaceIds(ctx, right);
  const here = new Set(
    rows(ctx, mockDb.onlineTests)
      .filter((row) => row.courseSpaceId !== null && spacesHere.has(row.courseSpaceId))
      .map((row) => row.id),
  );
  return count(
    rows(ctx, mockDb.testAttempts).filter(
      (row) =>
        (row.status === "submitted" || row.status === "auto_submitted") && here.has(row.testId),
    ),
  );
}

/** Copies at a place of the right. */
function copies(ctx: Ctx, right: string) {
  const titles = new Map(
    rows(ctx, mockDb.catalogueRecords).map((row) => [row.id, row.institutionId]),
  );
  return rows(ctx, mockDb.libraryCopies).filter((row) => {
    const institution = titles.get(row.recordId);
    return institution !== undefined && allowedAt(ctx.viewer, right, institution, row.campusId);
  });
}

function loans(ctx: Ctx, right: string) {
  const here = new Set(copies(ctx, right).map((row) => row.id));
  return rows(ctx, mockDb.libraryLoans).filter(
    (row) => (row.status === "active" || row.status === "overdue") && here.has(row.copyId),
  );
}

function holdsReady(ctx: Ctx, right: string): Found {
  const here = new Set(copies(ctx, right).map((row) => row.recordId));
  return count(
    rows(ctx, mockDb.libraryHolds).filter(
      (row) => row.status === "ready" && here.has(row.recordId),
    ),
  );
}

function diaryToday(ctx: Ctx, right: string): Found {
  const here = learnersAt(ctx.viewer, right);
  const children = rows(ctx, mockDb.diaryEntries)
    .filter(
      (row) =>
        tenantDate(ctx.viewer.tenantId, row.occurredAt) === ctx.today && here.has(row.learnerId),
    )
    .map((row) => row.learnerId);
  return { value: new Set(children).size };
}

function summariesDraft(ctx: Ctx, right: string): Found {
  const here = learnersAt(ctx.viewer, right);
  return count(
    rows(ctx, mockDb.daySummaries).filter(
      (row) => row.date === ctx.today && row.status === "draft" && here.has(row.learnerId),
    ),
  );
}

export const TEACHING = {
  M30: {
    figures: [
      figure("coursesPublished", "M30", "m30.course.read", "count", COURSES, courses("published")),
      figure("coursesDraft", "M30", "m30.course.manage", "count", COURSES, courses("draft")),
      figure("discussionsWeek", "M30", "m30.course.read", "count", COURSES, discussions),
    ],
    series: [],
  },
  M32: {
    figures: [
      figure("homeworkOpen", "M32", "m32.assignment.read", "count", HOMEWORK, (ctx) =>
        homework(ctx, "open"),
      ),
      figure("homeworkDue", "M32", "m32.assignment.read", "count", HOMEWORK, (ctx) =>
        homework(ctx, "due"),
      ),
      figure("homeworkToMark", "M32", "m32.submission.mark", "count", HOMEWORK, homeworkToMark),
    ],
    series: [],
  },
  M33: {
    figures: [
      figure("testsOpen", "M33", "m33.test.read", "count", TESTS, (ctx) => tests(ctx, "open")),
      figure("testsSoon", "M33", "m33.test.read", "count", TESTS, (ctx) => tests(ctx, "soon")),
      figure("testsToMark", "M33", "m33.test.manage", "count", TESTS, testsToMark),
    ],
    series: [],
  },
  M37: {
    figures: [
      figure("diaryToday", "M37", DIARY, "count", EARLY, diaryToday),
      figure("summariesDraft", "M37", DIARY, "count", EARLY, summariesDraft),
    ],
    series: [],
  },
  M39: {
    figures: [
      figure("loansOut", "M39", DESK, "count", LIBRARY, (ctx, right) => count(loans(ctx, right))),
      figure("loansOverdue", "M39", DESK, "count", LIBRARY, (ctx, right) =>
        count(loans(ctx, right).filter((row) => row.dueOn < ctx.today)),
      ),
      figure("holdsReady", "M39", DESK, "count", LIBRARY, holdsReady),
    ],
    series: [],
  },
} as const satisfies Readonly<Record<string, Dashboard>>;
