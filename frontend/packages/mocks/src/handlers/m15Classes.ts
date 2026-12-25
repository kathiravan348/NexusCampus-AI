import {
  ClassGroupCopyInputSchema,
  ClassGroupInputSchema,
  ClassGroupSchema,
  SubjectOfferingSchema,
  SubjectOfferingUpdateSchema,
  SubjectOfferingsInputSchema,
  TeacherSchema,
  pageSchema,
  type ClassGroup,
  type ClassGroupInput,
  type RoleProfile,
  type SubjectOffering,
} from "@nexus/contracts";
import { ApiFailure, ofTenant, tenantDate, type Viewer } from "../context";
import { mockDb } from "../db";
import { allowedAt } from "./m02Granting";
import { MANAGE, invalid, own, upsert } from "./m15Writes";
import { get, list } from "./route";
import { appendAudit, json, newId, readBody, writeRoute } from "./write";

/* Class groups, their subjects and teachers (NEX-791): the same answers as `m15/classes.py`. */

const DUPLICATE = "A class group with this code already exists for this academic year";

const conflict = (path: string, message: string): never => {
  throw new ApiFailure("conflict", [{ path, message }]);
};
const managed = (viewer: Viewer, row: Pick<ClassGroup, "institutionId" | "campusId">) =>
  allowedAt(viewer, MANAGE.permission, row.institutionId, row.campusId);

function currentStaff(viewer: Viewer): RoleProfile[] {
  const today = tenantDate(viewer.tenantId, new Date());
  return ofTenant(mockDb.roleProfiles, viewer.tenantId).filter(
    (row) =>
      row.kind === "staff" &&
      row.status === "active" &&
      (row.effectiveTo === null || row.effectiveTo >= today),
  );
}

function checkStaff(viewer: Viewer, institutionId: string, ids: readonly string[], path: string) {
  const known = currentStaff(viewer).filter((row) => row.institutionId === institutionId);
  if (ids.some((id) => !known.some((row) => row.id === id))) {
    invalid(path, "Not a current staff member of this institution");
  }
}

/** Checks every reference and returns the institution; `kept` may stay although that person has left. */
function checkGroup(viewer: Viewer, input: ClassGroupInput, kept: string | null = null): string {
  const { tenantId } = viewer;
  const program = ofTenant(mockDb.programs, tenantId).find((row) => row.id === input.programId);
  if (!program) return invalid("programId", "Program does not belong to this tenant");
  const { institutionId } = program;
  const inPlace = (rows: readonly { id: string; institutionId: string }[], id: string) =>
    rows.some((row) => row.id === id && row.institutionId === institutionId);
  if (!inPlace(mockDb.calendars, input.academicYearId)) {
    invalid("academicYearId", "Academic year does not belong to this institution");
  }
  const level = mockDb.yearLevels.find((row) => row.id === input.yearLevelId);
  if (input.yearLevelId !== null && level?.programId !== program.id) {
    invalid("yearLevelId", "Year level does not belong to this program");
  }
  if (input.campusId !== null && !inPlace(mockDb.campuses, input.campusId)) {
    invalid("campusId", "Campus does not belong to this institution");
  }
  if (!managed(viewer, { institutionId, campusId: input.campusId })) {
    invalid("campusId", "Campus does not belong to your place");
  }
  const teacher = input.homeroomStaffProfileId;
  if (teacher !== null && teacher !== kept) {
    checkStaff(viewer, institutionId, [teacher], "homeroomStaffProfileId");
  }
  return institutionId;
}

const codeTaken = (yearId: string, code: string, ownId = "") =>
  mockDb.classGroups.some(
    (row) =>
      row.academicYearId === yearId &&
      row.id !== ownId &&
      row.code.toLowerCase() === code.toLowerCase(),
  );

const audit = (viewer: Viewer, action: string, targetId: string, fields: readonly string[]) =>
  appendAudit(viewer, {
    module: "M15",
    action: `m15.${action}`,
    targetType: action === "classGroup.copied" ? "academicCalendar" : action.split(".")[0]!,
    targetId,
    fields,
  });

const stamps = (createdAt?: string) => {
  const now = new Date().toISOString();
  return { createdAt: createdAt ?? now, updatedAt: createdAt && createdAt > now ? createdAt : now };
};

export async function saveGroup(viewer: Viewer, input: ClassGroupInput, old?: ClassGroup) {
  if (old && !managed(viewer, old)) throw new ApiFailure("not_found");
  if (old && old.academicYearId !== input.academicYearId) {
    invalid("academicYearId", "A class group stays in its academic year");
  }
  if (old && old.programId !== input.programId) {
    invalid("programId", "A class group stays in its program");
  }
  const institutionId = checkGroup(viewer, input, old?.homeroomStaffProfileId);
  if (
    old &&
    old.yearLevelId !== input.yearLevelId &&
    mockDb.enrolments.some((row) => row.classGroupId === old.id)
  ) {
    conflict("yearLevelId", "The class group has learners in its year level");
  }
  if (codeTaken(input.academicYearId, input.code, old?.id)) conflict("code", DUPLICATE);
  const row = ClassGroupSchema.parse({
    ...input,
    id: old?.id ?? newId("clg"),
    tenantId: viewer.tenantId,
    institutionId,
    ...stamps(old?.createdAt),
  });
  mockDb.classGroups = upsert(mockDb.classGroups, row);
  const fields = Object.keys(input).filter(
    (key) => !old || (key !== "academicYearId" && key !== "programId"),
  );
  await audit(viewer, old ? "classGroup.updated" : "classGroup.created", row.id, fields);
  return row;
}

const overlaps = (one: string | null, other: string | null) =>
  one === null || other === null || one === other;

function checkPeriod(group: ClassGroup, periodId: string | null, path: string) {
  const year = mockDb.calendars.find((row) => row.id === group.academicYearId);
  if (periodId !== null && !year?.periods.some((row) => row.id === periodId)) {
    invalid(path, "Period does not belong to the academic year");
  }
}

/** Everything that names a subject offering, as the foreign keys of the database do. */
const usesOffering = (id: string) =>
  Object.values(mockDb).some(
    (rows) =>
      Array.isArray(rows) &&
      rows.some(
        (row: { readonly subjectOfferingId?: string | null } | null) =>
          row?.subjectOfferingId === id,
      ),
  );

function offeringOf(viewer: Viewer, id: string | undefined) {
  const row = own(mockDb.subjectOfferings, viewer, id);
  const group = own(mockDb.classGroups, viewer, row.classGroupId);
  if (!managed(viewer, group)) throw new ApiFailure("not_found");
  return { row, group };
}

export const m15ClassHandlers = [
  get("/teachers", MANAGE, (ctx) => {
    const nameOf = (id: string) => mockDb.people.find((row) => row.id === id)?.legalName ?? id;
    const rows = currentStaff(ctx.viewer)
      .filter((row) => managed(ctx.viewer, row))
      .map((row) => ({
        staffProfileId: row.id,
        name: nameOf(row.personId),
        institutionId: row.institutionId,
        campusId: row.campusId,
      }))
      .sort((a, b) => a.name.localeCompare(b.name));
    return list(ctx, rows, pageSchema(TeacherSchema));
  }),
  writeRoute("post", "/class-groups", MANAGE, async ({ viewer, request }) =>
    json(await saveGroup(viewer, await readBody(request, ClassGroupInputSchema)), 201),
  ),
  writeRoute("put", "/class-groups/:id", MANAGE, async ({ viewer, request, params }) => {
    const input = await readBody(request, ClassGroupInputSchema);
    return json(await saveGroup(viewer, input, own(mockDb.classGroups, viewer, params["id"])));
  }),
  writeRoute("post", "/class-groups/copy", MANAGE, async ({ viewer, request }) => {
    const input = await readBody(request, ClassGroupCopyInputSchema);
    const { academicYearId } = input;
    const year = ofTenant(mockDb.calendars, viewer.tenantId).find(
      (row) => row.id === academicYearId,
    );
    if (!year) invalid("academicYearId", "Academic year does not belong to this tenant");
    const codes = new Set<string>();
    const sources = input.classGroupIds.map((id, index) => {
      const path = `classGroupIds.${index}`;
      const row = ofTenant(mockDb.classGroups, viewer.tenantId).find((group) => group.id === id);
      if (!row || row.institutionId !== year?.institutionId) {
        return invalid(path, "Class group does not belong to the institution of the academic year");
      }
      if (!managed(viewer, row)) invalid(path, "Class group does not belong to your place");
      const code = row.code.toLowerCase();
      if (codes.has(code) || codeTaken(academicYearId, code)) conflict(path, DUPLICATE);
      codes.add(code);
      return row;
    });
    const subjectOfferings: SubjectOffering[] = [];
    const classGroups = sources.map((source) => {
      const copy = ClassGroupSchema.parse({
        ...source,
        ...stamps(),
        id: newId("clg"),
        academicYearId,
        homeroomStaffProfileId: null,
      });
      const taught = mockDb.subjectOfferings.filter(
        (row) =>
          row.classGroupId === source.id &&
          mockDb.subjects.some((subject) => subject.id === row.subjectId && subject.active),
      );
      const seen = new Set<string>();
      for (const row of input.withSubjects ? taught : []) {
        if (seen.has(row.subjectId)) continue;
        seen.add(row.subjectId);
        subjectOfferings.push({
          ...row,
          ...stamps(),
          id: newId("off"),
          academicYearId,
          periodId: null,
          classGroupId: copy.id,
          staffProfileIds: [],
        });
      }
      return copy;
    });
    mockDb.classGroups = [...mockDb.classGroups, ...classGroups];
    mockDb.subjectOfferings = [...mockDb.subjectOfferings, ...subjectOfferings];
    const fields = input.withSubjects ? ["classGroups", "subjectOfferings"] : ["classGroups"];
    await audit(viewer, "classGroup.copied", academicYearId, fields);
    return json({ classGroups, subjectOfferings }, 201);
  }),
  writeRoute("post", "/subject-offerings", MANAGE, async ({ viewer, request }) => {
    const input = await readBody(request, SubjectOfferingsInputSchema);
    const group = ofTenant(mockDb.classGroups, viewer.tenantId).find(
      (row) => row.id === input.classGroupId,
    );
    if (!group || !managed(viewer, group)) {
      return invalid("classGroupId", "Class group does not belong to your place");
    }
    const there = mockDb.subjectOfferings.filter((row) => row.classGroupId === group.id);
    const subjectOfferings = input.offerings.map((offering, index) => {
      const path = `offerings.${index}`;
      const { subjectId, periodId, staffProfileIds } = offering;
      const subject = mockDb.subjects.find((row) => row.id === subjectId);
      if (!subject?.active || subject.institutionId !== group.institutionId) {
        invalid(`${path}.subjectId`, "Not a subject in use at this institution");
      }
      checkPeriod(group, periodId, `${path}.periodId`);
      checkStaff(viewer, group.institutionId, staffProfileIds, `${path}.staffProfileIds`);
      if (there.some((row) => row.subjectId === subjectId && overlaps(row.periodId, periodId))) {
        conflict(`${path}.subjectId`, "The class group already has this subject then");
      }
      const row = SubjectOfferingSchema.parse({
        ...offering,
        ...stamps(),
        id: newId("off"),
        tenantId: viewer.tenantId,
        academicYearId: group.academicYearId,
        classGroupId: group.id,
      });
      there.push(row);
      return row;
    });
    mockDb.subjectOfferings = [...mockDb.subjectOfferings, ...subjectOfferings];
    const fields = ["classGroupId", "subjectId", "periodId", "staffProfileIds", "weeklyPeriods"];
    for (const row of subjectOfferings) {
      await audit(viewer, "subjectOffering.created", row.id, fields);
    }
    return json({ subjectOfferings }, 201);
  }),
  writeRoute("put", "/subject-offerings/:id", MANAGE, async ({ viewer, request, params }) => {
    const input = await readBody(request, SubjectOfferingUpdateSchema);
    const { row, group } = offeringOf(viewer, params["id"]);
    checkPeriod(group, input.periodId, "periodId");
    const added = input.staffProfileIds.filter((id) => !row.staffProfileIds.includes(id));
    checkStaff(viewer, group.institutionId, added, "staffProfileIds");
    const others = mockDb.subjectOfferings.filter(
      (item) =>
        item.classGroupId === group.id && item.subjectId === row.subjectId && item.id !== row.id,
    );
    if (others.some((item) => overlaps(item.periodId, input.periodId))) {
      conflict("periodId", "The class group already has this subject then");
    }
    const saved = SubjectOfferingSchema.parse({ ...row, ...input, ...stamps(row.createdAt) });
    mockDb.subjectOfferings = upsert(mockDb.subjectOfferings, saved);
    await audit(viewer, "subjectOffering.updated", row.id, Object.keys(input));
    return json(saved);
  }),
  writeRoute("delete", "/subject-offerings/:id", MANAGE, async ({ viewer, params }) => {
    const { row } = offeringOf(viewer, params["id"]);
    if (usesOffering(row.id)) {
      conflict("subjectOfferingId", "The subject of this class is in use");
    }
    mockDb.subjectOfferings = mockDb.subjectOfferings.filter((item) => item.id !== row.id);
    await audit(viewer, "subjectOffering.removed", row.id, ["subjectId"]);
    return new Response(null, { status: 204 });
  }),
];
