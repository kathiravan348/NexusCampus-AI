import {
  AssessmentInputSchema,
  AssessmentSchema,
  AssessmentStatusInputSchema,
  GradingSchemeInputSchema,
  GradingSchemeSchema,
  WeightsInputSchema,
  WeightsPreviewSchema,
  WeightsSaveInputSchema,
  type Assessment,
  type AssessmentInput,
  type AssessmentStatus,
  type GradingSchemeInput,
  type WeightsInput,
} from "@nexus/contracts";
import { ApiFailure, ofTenant, type Viewer } from "../context";
import { mockDb } from "../db";
import { allowedAt } from "./m02Granting";
import { invalid, upsert } from "./m15Writes";
import { activeStaffId, clash } from "./m18Setup";
import { cellsOf, resultOf } from "./m20Results";
import { rosterFor } from "./m20Roster";
import { found } from "./route";
import { appendAudit, json, newId, readBody, writeRoute } from "./write";

/* Grading schemes, assessments, their steps and weights (NEX-810): the order and errors of `m20/setup.py`. */

const ENTER = { module: "M20", permission: "m20.marks.enter" } as const;
/** The "head right": grading schemes, and the steps to and from moderated and published. */
const HEAD = { module: "M20", permission: "m15.structure.manage" } as const;
const STEPS: Record<AssessmentStatus, readonly AssessmentStatus[]> = {
  draft: ["open"],
  open: ["draft", "marking"],
  marking: ["open", "moderated"],
  moderated: ["marking", "published"],
  published: ["moderated"],
};
const isClosed = (status: AssessmentStatus) => status === "moderated" || status === "published";

/** The subject of a class, at a place where the viewer enters marks; else 404. */
export function classOf(viewer: Viewer, offeringId: string | undefined) {
  const offering = found(
    ofTenant(mockDb.subjectOfferings, viewer.tenantId).find((row) => row.id === offeringId),
  );
  const group = found(mockDb.classGroups.find((row) => row.id === offering.classGroupId));
  const { institutionId, campusId } = group;
  if (!allowedAt(viewer, ENTER.permission, institutionId, campusId)) {
    throw new ApiFailure("not_found");
  }
  return {
    offering,
    institutionId,
    isHead: allowedAt(viewer, HEAD.permission, institutionId, campusId),
  };
}

function ownAssessment(viewer: Viewer, id: string | undefined) {
  const row = found(ofTenant(mockDb.assessments, viewer.tenantId).find((item) => item.id === id));
  return { row, place: classOf(viewer, row.subjectOfferingId) };
}

const audited = (
  viewer: Viewer,
  action: string,
  targetType: string,
  targetId: string,
  fields: string[],
) => appendAudit(viewer, { module: "M20", action: `m20.${action}`, targetType, targetId, fields });

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

function saveScheme(viewer: Viewer, input: GradingSchemeInput, id: string | null) {
  activeStaffId(viewer);
  const { institutionId } = input;
  const manages = (at: string) => allowedAt(viewer, HEAD.permission, at, null);
  const old =
    id === null
      ? undefined
      : found(ofTenant(mockDb.gradingSchemes, viewer.tenantId).find((row) => row.id === id));
  if (old && !manages(old.institutionId)) throw new ApiFailure("not_found");
  if (old && old.institutionId !== institutionId) {
    invalid("institutionId", "It stays in its institution");
  }
  if (!manages(institutionId)) {
    invalid("institutionId", "Institution does not belong to your place");
  }
  const taken = mockDb.gradingSchemes.some(
    (row) => row.institutionId === institutionId && row.id !== id && same(row.name, input.name),
  );
  if (taken) clash("name", "This name already exists in the institution");
  const now = new Date().toISOString();
  const row = GradingSchemeSchema.parse({
    ...input,
    id: old?.id ?? newId("gsc"),
    tenantId: viewer.tenantId,
    createdAt: old?.createdAt ?? now,
    updatedAt: now,
  });
  mockDb.gradingSchemes = upsert(mockDb.gradingSchemes, row);
  return row;
}

const marksOf = (id: string) => mockDb.markEntries.filter((row) => row.assessmentId === id);

function saveAssessment(viewer: Viewer, input: AssessmentInput, id: string | null): Assessment {
  activeStaffId(viewer);
  const old = id === null ? null : ownAssessment(viewer, id).row;
  if (!old) classOf(viewer, input.subjectOfferingId);
  if (old && old.subjectOfferingId !== input.subjectOfferingId) {
    invalid("subjectOfferingId", "It stays in its subject");
  }
  if (old && isClosed(old.status)) clash("status", "The assessment is closed");
  const { rubricId } = input;
  const rubrics = ofTenant(mockDb.rubrics, viewer.tenantId);
  if (rubricId !== null && !rubrics.some((row) => row.id === rubricId)) {
    invalid("rubricId", "Choose a rubric");
  }
  const taken = mockDb.assessments.some(
    (row) =>
      row.subjectOfferingId === input.subjectOfferingId &&
      row.id !== id &&
      same(row.name, input.name),
  );
  if (taken) clash("name", "This name already exists in the subject");
  if (old) {
    const marks = marksOf(old.id);
    if (marks.length > 0 && rubricId !== old.rubricId) clash("rubricId", "Marks exist already");
    if (marks.length > 0 && input.weightPercent !== old.weightPercent) {
      clash("weightPercent", "Marks exist already; change the weights of the subject");
    }
    if (marks.some((row) => (row.marks ?? 0) > input.maxMarks)) {
      clash("maxMarks", "A learner has more marks");
    }
  }
  const now = new Date().toISOString();
  const row = AssessmentSchema.parse({
    ...input,
    id: old?.id ?? newId("asm"),
    tenantId: viewer.tenantId,
    status: old?.status ?? "draft",
    createdAt: old?.createdAt ?? now,
    updatedAt: now,
  });
  mockDb.assessments = upsert(mockDb.assessments, row);
  return row;
}

function move(viewer: Viewer, id: string | undefined, status: AssessmentStatus): Assessment {
  activeStaffId(viewer);
  const { row: old, place } = ownAssessment(viewer, id);
  if (!STEPS[old.status].includes(status)) clash("status", "This step is not possible now");
  if ((isClosed(old.status) || isClosed(status)) && !place.isHead) {
    throw new ApiFailure("forbidden");
  }
  const marks = marksOf(old.id);
  if (status === "draft" && marks.length > 0) clash("marks", "Marks exist already");
  if (status === "moderated" && old.status === "marking") {
    const given = new Set(
      marks.filter((row) => row.absent || row.marks !== null).map((row) => row.learnerId),
    );
    if (rosterFor(place.offering).some((row) => !given.has(row.learnerId))) {
      clash("marks", "A learner has neither a mark nor an absence");
    }
  }
  const row = { ...old, status, updatedAt: new Date().toISOString() };
  mockDb.assessments = upsert(mockDb.assessments, row);
  return row;
}

function compare(viewer: Viewer, offeringId: string | undefined, input: WeightsInput) {
  activeStaffId(viewer);
  const { offering, institutionId, isHead } = classOf(viewer, offeringId);
  const rows = mockDb.assessments.filter((row) => row.subjectOfferingId === offering.id);
  const given = new Map(input.weights.map((item) => [item.assessmentId, item.weightPercent]));
  if (given.size !== rows.length || rows.some((row) => !given.has(row.id))) {
    invalid("weights", "Give the weight of every assessment of the subject once");
  }
  const scheme = mockDb.gradingSchemes.find((row) => row.id === input.gradingSchemeId);
  if (input.gradingSchemeId !== null && scheme?.institutionId !== institutionId) {
    invalid("gradingSchemeId", "Choose a grading scheme of the institution");
  }
  if (
    !isHead &&
    rows.some((row) => isClosed(row.status) && given.get(row.id) !== row.weightPercent)
  ) {
    throw new ApiFailure("forbidden");
  }
  const byId = new Map(rows.map((row) => [row.id, row]));
  const maxOf = (id: string) => byId.get(id)!.maxMarks;
  const bands = scheme?.bands ?? [];
  const learners = cellsOf(offering, rows).map(({ learnerId, rollNumber, cells }) => ({
    learnerId,
    rollNumber,
    before: resultOf(cells, maxOf, (id) => byId.get(id)!.weightPercent, bands),
    after: resultOf(cells, maxOf, (id) => given.get(id)!, bands),
  }));
  const changed = learners.filter(
    ({ before, after }) => JSON.stringify(before) !== JSON.stringify(after),
  ).length;
  return { offering, given, seen: WeightsPreviewSchema.parse({ rows: learners, changed }) };
}

export const m20SetupHandlers = [
  writeRoute("post", "/grading-schemes", HEAD, async ({ viewer, request }) => {
    const row = saveScheme(viewer, await readBody(request, GradingSchemeInputSchema), null);
    await audited(viewer, "gradingScheme.created", "gradingScheme", row.id, [
      "name",
      "kind",
      "bands",
    ]);
    return json(row, 201);
  }),
  writeRoute("put", "/grading-schemes/:id", HEAD, async ({ viewer, request, params }) => {
    const input = await readBody(request, GradingSchemeInputSchema);
    const row = saveScheme(viewer, input, params["id"] ?? "");
    await audited(viewer, "gradingScheme.updated", "gradingScheme", row.id, [
      "name",
      "kind",
      "bands",
    ]);
    return json(row);
  }),
  writeRoute("post", "/assessments", ENTER, async ({ viewer, request }) => {
    const input = await readBody(request, AssessmentInputSchema);
    const row = saveAssessment(viewer, input, null);
    await audited(viewer, "assessment.created", "assessment", row.id, Object.keys(input));
    return json(row, 201);
  }),
  writeRoute("put", "/assessments/:id", ENTER, async ({ viewer, request, params }) => {
    const input = await readBody(request, AssessmentInputSchema);
    const row = saveAssessment(viewer, input, params["id"] ?? "");
    await audited(viewer, "assessment.updated", "assessment", row.id, Object.keys(input));
    return json(row);
  }),
  writeRoute("post", "/assessments/:id/status", ENTER, async ({ viewer, request, params }) => {
    const { status } = await readBody(request, AssessmentStatusInputSchema);
    const row = move(viewer, params["id"], status);
    await audited(viewer, "assessment.moved", "assessment", row.id, ["status"]);
    return json(row);
  }),
  writeRoute(
    "post",
    "/subject-offerings/:id/weights/preview",
    ENTER,
    async ({ viewer, request, params }) =>
      json(compare(viewer, params["id"], await readBody(request, WeightsInputSchema)).seen),
  ),
  writeRoute(
    "post",
    "/subject-offerings/:id/weights",
    ENTER,
    async ({ viewer, request, params }) => {
      const input = await readBody(request, WeightsSaveInputSchema);
      const { offering, given, seen } = compare(viewer, params["id"], input);
      if (seen.changed !== input.changed) {
        clash("changed", "The results changed after the preview");
      }
      const updatedAt = new Date().toISOString();
      mockDb.assessments = mockDb.assessments.map((row) =>
        given.has(row.id) && given.get(row.id) !== row.weightPercent
          ? { ...row, weightPercent: given.get(row.id)!, updatedAt }
          : row,
      );
      await audited(viewer, "weights.updated", "subjectOffering", offering.id, ["weightPercent"]);
      return json(seen);
    },
  ),
];
