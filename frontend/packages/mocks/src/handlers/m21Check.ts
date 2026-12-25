import type { Exam, ExamCheck, ExamPaper, ExamProblem } from "@nexus/contracts";
import { ofTenant } from "../context";
import { mockDb } from "../db";
import { found } from "./route";

/* What still stops an exam from being final (D240), as `m21/check.py`. */

const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
const LAST_MINUTE = 24 * 60 - 1;

/** Learners of the paper's class on its day, in roll number order. */
export function paperRoster(paper: ExamPaper): string[] {
  const { tenantId, subjectOfferingId, date } = paper;
  const offering = found(
    ofTenant(mockDb.subjectOfferings, tenantId).find((row) => row.id === subjectOfferingId),
  );
  if (!offering.classGroupId) return [];
  const learners = new Set(ofTenant(mockDb.learners, tenantId).map((row) => row.id));
  const placements = ofTenant(mockDb.enrolments, tenantId)
    .filter(
      (row) =>
        learners.has(row.learnerId) &&
        row.classGroupId === offering.classGroupId &&
        row.effectiveFrom <= date &&
        (row.effectiveTo === null || row.effectiveTo >= date),
    )
    .sort(
      (a, b) =>
        Number(a.rollNumber === null) - Number(b.rollNumber === null) ||
        (a.rollNumber ?? "").localeCompare(b.rollNumber ?? "", "en", { numeric: true }) ||
        a.learnerId.localeCompare(b.learnerId),
    );
  return [...new Set(placements.map((row) => row.learnerId))];
}

function extraPercent(learnerId: string, date: string): number {
  const plans = new Set(
    mockDb.supportPlans
      .filter(
        (row) =>
          row.learnerId === learnerId && (row.status === "active" || row.status === "under_review"),
      )
      .map((row) => row.id),
  );
  const percents = mockDb.accommodations
    .filter(
      (row) =>
        plans.has(row.planId) &&
        row.active &&
        row.category === "extra_time" &&
        (row.appliesTo === "exams" || row.appliesTo === "all") &&
        row.startOn <= date &&
        (row.endOn === null || row.endOn >= date),
    )
    .map((row) => row.extraTimePercent ?? 0);
  return Math.max(0, ...percents);
}

function sittingOf(paper: ExamPaper) {
  const start = minutes(paper.start);
  const end = minutes(paper.end);
  const ends = new Map(
    paperRoster(paper).map((learnerId): [string, number] => {
      const extra = Math.ceil(((end - start) * extraPercent(learnerId, paper.date)) / 100);
      return [learnerId, Math.min(LAST_MINUTE, end + extra)];
    }),
  );
  return { paper, start, ends, end: Math.max(end, ...ends.values()) };
}

const clock = (value: number) =>
  [Math.floor(value / 60), value % 60].map((part) => String(part).padStart(2, "0")).join(":");

export function checkExam(exam: Exam): ExamCheck {
  const { tenantId } = exam;
  const exams = new Map(ofTenant(mockDb.exams, tenantId).map((row) => [row.id, row]));
  const all = ofTenant(mockDb.examPapers, tenantId);
  const own = all.filter((row) => row.examId === exam.id);
  const days = new Set(own.map((row) => row.date));
  const others = all.filter(
    (row) =>
      row.examId !== exam.id &&
      days.has(row.date) &&
      exams.get(row.examId)?.institutionId === exam.institutionId,
  );
  const sittings = [...own, ...others].map(sittingOf);
  const active = new Set(mockDb.rooms.filter((row) => row.active).map((row) => row.id));
  return {
    papers: sittings.slice(0, own.length).map((sitting) => {
      const { paper, start, end, ends } = sitting;
      const seated = new Set(
        mockDb.seatAssignments
          .filter((row) => row.examPaperId === paper.id)
          .map((row) => row.learnerId),
      );
      const sameDay = sittings.filter((s) => s !== sitting && s.paper.date === paper.date);
      const problems: ExamProblem[] = [];
      if (paper.roomIds.length === 0 || !paper.roomIds.every((id) => active.has(id))) {
        problems.push("rooms");
      }
      if (
        ends.size === 0 ||
        seated.size !== ends.size ||
        [...ends.keys()].some((id) => !seated.has(id))
      ) {
        problems.push("seats");
      }
      const sharesRoom = sameDay.some(
        (s) =>
          s.start < end &&
          start < s.end &&
          s.paper.roomIds.some((id) => paper.roomIds.includes(id)),
      );
      if (sharesRoom) problems.push("roomClash");
      const sharesLearner = sameDay.some((s) =>
        [...s.ends].some(([id, until]) => s.start < (ends.get(id) ?? 0) && start < until),
      );
      if (sharesLearner) problems.push("learnerClash");
      return {
        examPaperId: paper.id,
        lateEnd: end === minutes(paper.end) ? null : clock(end),
        problems,
      };
    }),
  };
}
