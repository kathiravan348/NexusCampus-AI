import type { AttendanceMark } from "@nexus/contracts";

/** A correction is a new mark: only the last mark of a learner in a session counts, as `m17/latest.py`. */
export function latestMarks(marks: readonly AttendanceMark[]): AttendanceMark[] {
  const latest = new Map<string, AttendanceMark>();
  for (const mark of marks) {
    const key = `${mark.sessionId}|${mark.learnerId}`;
    const known = latest.get(key);
    if (!known || Date.parse(mark.markedAt) >= Date.parse(known.markedAt)) latest.set(key, mark);
  }
  return [...latest.values()];
}
