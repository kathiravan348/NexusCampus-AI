import {
  ReportCardCheckSchema,
  ReportCardSchema,
  ReportCardsInputSchema,
  ReportCardsMadeSchema,
  ReportCardsMakeInputSchema,
  type ReportCard,
  type ReportCardCheck,
  type ReportCardsInput,
} from "@nexus/contracts";
import { ApiFailure, ofTenant, type Viewer } from "../context";
import { mockDb } from "../db";
import { allowedAt } from "./m02Granting";
import { invalid } from "./m15Writes";
import { activeStaffId, clash } from "./m18Setup";
import { cellsOf, resultOf } from "./m20Results";
import { MAKER } from "./m22Cards";
import { found } from "./route";
import { appendAudit, json, newId, readBody, writeRoute } from "./write";

/* Makes report cards from the closed marks of a class (NEX-813, D319, D322), as `m22/make.py`. */

type Line = ReportCard["lines"][number];
type Row = ReportCardCheck["rows"][number];

const gradeOf = (line: Line | undefined) =>
  line ? { grade: line.grade, marksPercent: line.marksPercent } : null;

function changesOf(old: readonly Line[], now: readonly Line[]): Row["changes"] {
  const lineOf = (lines: readonly Line[], id: string) => lines.find((row) => row.subjectId === id);
  return [...new Set([...now, ...old].map((line) => line.subjectId))]
    .map((subjectId) => ({
      subjectId,
      before: gradeOf(lineOf(old, subjectId)),
      after: gradeOf(lineOf(now, subjectId)),
    }))
    .filter(
      ({ before, after }) =>
        before?.grade !== after?.grade || before?.marksPercent !== after?.marksPercent,
    );
}

function planFor(viewer: Viewer, input: ReportCardsInput) {
  activeStaffId(viewer);
  const { tenantId } = viewer;
  const group = found(
    ofTenant(mockDb.classGroups, tenantId).find((row) => row.id === input.classGroupId),
  );
  if (!allowedAt(viewer, MAKER.permission, group.institutionId, group.campusId)) {
    throw new ApiFailure("not_found");
  }
  const year = mockDb.calendars.find((row) => row.id === group.academicYearId);
  const period = year?.periods.find((row) => row.id === input.periodId);
  if (input.periodId !== null && !period) invalid("periodId", "Choose a term of the academic year");
  const scheme = mockDb.gradingSchemes.find((row) => row.id === input.gradingSchemeId);
  if (scheme?.institutionId !== group.institutionId) {
    return invalid("gradingSchemeId", "Choose a grading scheme of the institution");
  }
  const nameOf = (id: string) =>
    mockDb.subjects.find((row) => row.id === id)?.name.toLowerCase() ?? "";
  const offerings = ofTenant(mockDb.subjectOfferings, tenantId)
    .filter((row) => row.classGroupId === group.id)
    .sort((a, b) => nameOf(a.subjectId).localeCompare(nameOf(b.subjectId)));
  const assessments = ofTenant(mockDb.assessments, tenantId).filter(
    (row) =>
      row.status !== "draft" &&
      offerings.some((offering) => offering.id === row.subjectOfferingId) &&
      (!period ||
        (row.dueOn !== null && row.dueOn >= period.startsOn && row.dueOn <= period.endsOn)),
  );
  const byId = new Map(assessments.map((row) => [row.id, row]));
  const lines = new Map<string, Line[]>();
  const current = new Map<string, ReportCard>();
  const learners = offerings[0] ? cellsOf(offerings[0], assessments) : [];
  const rows = learners.map(({ learnerId, cells }): Row => {
    const results = offerings.map(({ id, subjectId }) => ({
      subjectId,
      result: resultOf(
        new Map([...cells].filter(([key]) => byId.get(key)!.subjectOfferingId === id)),
        (key) => byId.get(key)!.maxMarks,
        (key) => byId.get(key)!.weightPercent,
        scheme.bands,
      ),
    }));
    const now = results.flatMap(({ subjectId, result: { grade, percent } }) =>
      grade === null ? [] : [{ subjectId, grade, marksPercent: percent, remark: null }],
    );
    const waits = results.some(
      ({ result }) => result.incomplete || (result.percent !== null && result.grade === null),
    );
    if (waits || now.length === 0) return { learnerId, state: "waiting", changes: [] };
    lines.set(learnerId, now);
    const cards = mockDb.reportCards.filter(
      (row) =>
        row.learnerId === learnerId &&
        row.academicYearId === group.academicYearId &&
        row.periodId === input.periodId,
    );
    const card =
      cards.find((row) => row.status === "draft" || row.status === "approved") ??
      cards.find((row) => row.status === "published");
    if (card) current.set(learnerId, card);
    const changes = changesOf(card?.lines ?? [], now);
    if (!card) return { learnerId, state: "new", changes };
    if (changes.length === 0) return { learnerId, state: "same", changes };
    return { learnerId, state: card.status === "published" ? "replace" : "update", changes };
  });
  const openAssessments = assessments.filter(
    (row) => row.status !== "moderated" && row.status !== "published",
  ).length;
  return { group, lines, current, check: ReportCardCheckSchema.parse({ openAssessments, rows }) };
}

export const m22MakeHandlers = [
  writeRoute("post", "/report-cards/check", MAKER, async ({ viewer, request }) =>
    json(planFor(viewer, await readBody(request, ReportCardsInputSchema)).check),
  ),
  writeRoute("post", "/report-cards/make", MAKER, async ({ viewer, request }) => {
    const { learnerIds, ...input } = await readBody(request, ReportCardsMakeInputSchema);
    const { group, lines, current, check } = planFor(viewer, input);
    if (check.openAssessments > 0) clash("openAssessments", "Marks are still open");
    const ready = new Set(
      check.rows
        .filter((row) => row.state !== "waiting" && row.state !== "same")
        .map((row) => row.learnerId),
    );
    const chosen = [...new Set(learnerIds)];
    if (chosen.some((id) => !ready.has(id))) {
      clash("learnerIds", "A learner has no new report card");
    }
    const now = new Date().toISOString();
    for (const learnerId of chosen) {
      const card = current.get(learnerId);
      const remarkOf = (id: string) =>
        card?.lines.find((line) => line.subjectId === id)?.remark ?? null;
      const change = {
        classGroupId: group.id,
        lines: lines.get(learnerId)!.map((line) => ({ ...line, remark: remarkOf(line.subjectId) })),
        status: "draft",
        updatedAt: now,
      };
      if (card && card.status !== "published") {
        Object.assign(card, change);
        continue;
      }
      mockDb.reportCards.push(
        ReportCardSchema.parse({
          ...change,
          id: newId("rpc"),
          tenantId: viewer.tenantId,
          learnerId,
          academicYearId: group.academicYearId,
          periodId: input.periodId,
          replacesId: card?.id ?? null,
          templateId: "standard",
          overallRemark: card?.overallRemark ?? null,
          publishedAt: null,
          createdAt: now,
        }),
      );
    }
    await appendAudit(viewer, {
      module: "M22",
      action: "m22.reportCards.made",
      targetType: "classGroup",
      targetId: group.id,
      fields: ["lines", "status"],
    });
    return json(ReportCardsMadeSchema.parse({ made: chosen.length }));
  }),
];
