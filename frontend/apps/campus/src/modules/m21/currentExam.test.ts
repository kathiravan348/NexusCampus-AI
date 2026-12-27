import type { Exam } from "@nexus/contracts";
import { mockDb } from "@nexus/mocks";
import { expect, it } from "vitest";
import { currentExam } from "./ScheduleTab";

const exam = (id: string, startsOn: string, endsOn: string, status: Exam["status"]): Exam => ({
  ...mockDb.exams[0]!,
  id,
  startsOn,
  endsOn,
  status,
});

it("opens on the exam that runs, else the next one, else the last one held", () => {
  const last = exam("last", "2026-08-01", "2026-08-09", "published");
  const old = exam("old", "2025-08-01", "2025-08-09", "published");
  const next = exam("next", "2026-12-28", "2027-01-08", "scheduled");
  const later = exam("later", "2027-03-01", "2027-03-12", "planned");
  const today = "2026-12-20";
  expect(currentExam([later, next, last, old], today)?.id).toBe("next");
  expect(currentExam([old, last], today)?.id).toBe("last");
  const running = exam("running", "2026-12-15", "2026-12-22", "running");
  expect(currentExam([later, next, running, old], today)?.id).toBe("running");
  expect(currentExam([], today)).toBeUndefined();
});
