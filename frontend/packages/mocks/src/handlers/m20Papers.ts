import { GradebookPaperInputSchema, GradebookPaperSchema, type Assessment } from "@nexus/contracts";
import { ApiFailure, ofTenant } from "../context";
import { mockDb as db } from "../db";
import { allowedAt } from "./m02Granting";
import { invalid } from "./m15Writes";
import { activeStaffId } from "./m18Setup";
import { cellsOf, resultOf } from "./m20Results";
import { found } from "./route";
import { appendAudit, json, readBody, writeRoute } from "./write";

const READ = "m20.marks.read";
const isClosed = (row: Assessment) => row.status === "moderated" || row.status === "published";

/** `POST /gradebook-papers` (NEX-811), as `m20/papers.py`: names, marks and results, never remarks. */
export const m20PaperHandler = writeRoute(
  "post",
  "/gradebook-papers",
  { module: "M20", permission: READ },
  async ({ viewer, request }) => {
    const input = await readBody(request, GradebookPaperInputSchema);
    activeStaffId(viewer);
    const { tenantId } = viewer;
    const group = found(
      ofTenant(db.classGroups, tenantId).find((row) => row.id === input.classGroupId),
    );
    for (const right of [READ, "m13.learner.read"]) {
      if (!allowedAt(viewer, right, group.institutionId, group.campusId)) {
        throw new ApiFailure("not_found");
      }
    }
    const subjects = ofTenant(db.subjectOfferings, tenantId)
      .filter((row) => row.classGroupId === group.id)
      .map((offering) => ({
        offering,
        name: found(db.subjects.find((row) => row.id === offering.subjectId)).name,
      }))
      .sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()));
    const { kind, assessmentId, subjectOfferingId, gradingSchemeId } = input;
    if (kind === "marks") found(subjects.find((row) => row.offering.id === subjectOfferingId));
    const assessments = ofTenant(db.assessments, tenantId)
      .filter(
        (row) =>
          subjects.some(({ offering }) => offering.id === row.subjectOfferingId) &&
          (kind === "blank" ? row.id === assessmentId : row.status !== "draft") &&
          (kind !== "marks" || row.subjectOfferingId === subjectOfferingId),
      )
      .sort((a, b) => (a.dueOn ?? "9999").localeCompare(b.dueOn ?? "9999"));
    if (kind === "blank") found(assessments[0]);
    const scheme = db.gradingSchemes.find((row) => row.id === gradingSchemeId);
    if (gradingSchemeId !== null && scheme?.institutionId !== group.institutionId) {
      invalid("gradingSchemeId", "Choose a grading scheme of the institution");
    }
    const shown = subjects.filter(({ offering }) =>
      assessments.some((row) => row.subjectOfferingId === offering.id),
    );
    const byId = new Map(assessments.map((row) => [row.id, row]));
    const learners = shown[0] ? cellsOf(shown[0].offering, assessments) : [];
    const rows = learners.map(({ learnerId, rollNumber, cells }) => {
      const learner = found(ofTenant(db.learners, tenantId).find((row) => row.id === learnerId));
      const person = found(db.people.find((row) => row.id === learner.personId));
      return {
        learnerId,
        name: person.preferredName ?? person.legalName,
        learnerNumber: learner.learnerNumber,
        rollNumber,
        cells: kind === "marks" ? assessments.map((row) => cells.get(row.id)!) : [],
        results:
          kind === "blank"
            ? []
            : shown.map(({ offering }) =>
                resultOf(
                  new Map(
                    [...cells].filter(([id]) => byId.get(id)!.subjectOfferingId === offering.id),
                  ),
                  (id) => byId.get(id)!.maxMarks,
                  (id) => byId.get(id)!.weightPercent,
                  scheme?.bands ?? [],
                ),
              ),
      };
    });
    await appendAudit(viewer, {
      module: "M20",
      action: "m20.gradebookPaper." + (input.output === "print" ? "printed" : "exported"),
      targetType: "classGroup",
      targetId: group.id,
      fields: [
        "kind",
        ...(assessmentId ? ["assessmentId"] : []),
        ...(subjectOfferingId ? ["subjectOfferingId"] : []),
      ],
    });
    return json(
      GradebookPaperSchema.parse({
        className: group.name,
        openAssessments: assessments.filter((row) => !isClosed(row)).length,
        assessments:
          kind === "result"
            ? []
            : assessments.map(({ id, name, maxMarks, weightPercent, dueOn }) => ({
                id,
                name,
                maxMarks,
                weightPercent,
                dueOn,
              })),
        subjects: shown.map(({ offering, name }) => ({ subjectOfferingId: offering.id, name })),
        rows,
      }),
    );
  },
);
