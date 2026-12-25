import type { Assessment, GradeBand, SubjectOffering, SubjectResult } from "@nexus/contracts";
import { mockDb } from "../db";
import { rosterFor } from "./m20Roster";

/* Results of one subject of a class (D238), as `m20/results.py`. */

export type CellState = "marked" | "absent" | "unmarked" | "not_enrolled";
export interface Cell {
  readonly state: CellState;
  readonly marks: number | null;
}

/** The learners of the class today, each with the state of every assessment that is not a draft. */
export function cellsOf(offering: SubjectOffering, assessments: readonly Assessment[]) {
  const counting = assessments.filter((row) => row.status !== "draft");
  const joinedOn = (learnerId: string) =>
    mockDb.enrolments
      .filter((row) => row.learnerId === learnerId && row.classGroupId === offering.classGroupId)
      .map((row) => row.effectiveFrom)
      .sort()[0]!;
  return rosterFor(offering).map(({ learnerId, rollNumber }) => ({
    learnerId,
    rollNumber,
    cells: new Map(
      counting.map((row): [string, Cell] => {
        const entry = mockDb.markEntries.find(
          (mark) => mark.assessmentId === row.id && mark.learnerId === learnerId,
        );
        if (entry?.absent) return [row.id, { state: "absent", marks: null }];
        if (entry && entry.marks !== null) return [row.id, { state: "marked", marks: entry.marks }];
        const early = row.dueOn !== null && row.dueOn < joinedOn(learnerId);
        return [row.id, { state: early ? "not_enrolled" : "unmarked", marks: null }];
      }),
    ),
  }));
}

/** A band includes its minimum and excludes its maximum; the last one includes 100. */
export const gradeOf = (bands: readonly GradeBand[], percent: number): string | null =>
  [...bands]
    .sort((a, b) => a.minPercent - b.minPercent)
    .filter((band) => band.minPercent <= percent)
    .at(-1)?.code ?? null;

export function resultOf(
  cells: ReadonlyMap<string, Cell>,
  maxOf: (id: string) => number,
  weightOf: (id: string) => number,
  bands: readonly GradeBand[],
): SubjectResult {
  let total = 0;
  let weight = 0;
  let incomplete = false;
  for (const [id, cell] of cells) {
    const share = weightOf(id);
    if (cell.state === "not_enrolled" || share === 0) continue;
    if (cell.state === "unmarked") {
      incomplete = true;
      continue;
    }
    weight += share;
    total += (share * (cell.marks ?? 0)) / maxOf(id);
  }
  if (weight === 0) return { percent: null, grade: null, incomplete };
  // The tiny extra rounds a half up, although floating point stores it just below.
  const percent = Math.round((total * 10_000) / weight + 1e-7) / 100;
  return { percent, grade: gradeOf(bands, percent), incomplete };
}
