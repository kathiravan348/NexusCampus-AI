import {
  ProgramInputSchema,
  ProgramSchema,
  StructureInputSchema,
  SubjectInputSchema,
  SubjectSchema,
  YearLevelSchema,
  type Program,
  type ProgramInput,
  type Subject,
  type SubjectInput,
  type YearLevel,
  type YearLevelInput,
} from "@nexus/contracts";
import { ApiFailure, ofTenant, type Viewer } from "../context";
import { mockDb } from "../db";
import { allowedAt } from "./m02Granting";
import { found } from "./route";
import { appendAudit, json, newId, readBody, writeRoute } from "./write";

/* Programs, year levels, subjects and starter templates (NEX-789): the same answers as `m15/writes.py`. */

export const MANAGE = { module: "M15", permission: "m15.structure.manage" } as const;
type Coded = { readonly id: string; readonly institutionId: string; readonly code: string };

export function invalid(path: string, message: string): never {
  throw new ApiFailure("invalid_request", [{ path, message }]);
}

function checkInstitution(viewer: Viewer, id: string, row?: Coded) {
  if (row && row.institutionId !== id) invalid("institutionId", "It stays in its institution");
  if (!ofTenant(mockDb.institutions, viewer.tenantId).some((entry) => entry.id === id)) {
    invalid("institutionId", "Institution does not belong to this tenant");
  }
  if (!allowedAt(viewer, MANAGE.permission, id, null)) {
    if (row) throw new ApiFailure("not_found");
    invalid("institutionId", "Institution does not belong to your place");
  }
}

function checkCode(
  rows: readonly Coded[],
  institutionId: string,
  code: string,
  path = "code",
  ownId = "",
) {
  const taken = rows.some(
    (row) =>
      row.institutionId === institutionId &&
      row.id !== ownId &&
      row.code.toLowerCase() === code.toLowerCase(),
  );
  if (taken) {
    throw new ApiFailure("conflict", [
      { path, message: "This code already exists in the institution" },
    ]);
  }
}

/** Everything that names a year level, as the foreign keys of the database do. */
const usesLevel = (id: string) =>
  [
    mockDb.classGroups,
    mockDb.enrolments,
    mockDb.applications,
    mockDb.feePlans,
    mockDb.syllabusUnits,
    mockDb.registrationWindows,
  ].some((rows) =>
    (rows as readonly { readonly yearLevelId?: string | null }[]).some(
      (row) => row.yearLevelId === id,
    ),
  );

function levelRows(
  program: Program,
  levels: readonly YearLevelInput[],
  removed: readonly string[],
): YearLevel[] {
  const known = mockDb.yearLevels.filter((row) => row.programId === program.id);
  const kept = new Set<string>();
  levels.forEach(({ id }, index) => {
    if (id === null) return;
    if (kept.has(id) || !known.some((row) => row.id === id)) {
      invalid(`levels.${index}.id`, "Year level does not belong to this program");
    }
    kept.add(id);
  });
  if (known.some((row) => !kept.has(row.id) && !removed.includes(row.id))) {
    throw new ApiFailure("conflict", [
      {
        path: "removedLevelIds",
        message: "The program has a year level that this list does not have",
      },
    ]);
  }
  if (known.some((row) => !kept.has(row.id) && usesLevel(row.id))) {
    throw new ApiFailure("conflict", [
      { path: "levels", message: "A year level that is in use cannot be removed" },
    ]);
  }
  return levels.map((level, index) =>
    YearLevelSchema.parse({
      id: level.id ?? newId("yrl"),
      tenantId: program.tenantId,
      programId: program.id,
      code: level.code,
      name: level.name,
      order: index + 1,
    }),
  );
}

export const upsert = <T extends { readonly id: string }>(rows: readonly T[], row: T): T[] =>
  rows.some((entry) => entry.id === row.id)
    ? rows.map((entry) => (entry.id === row.id ? row : entry))
    : [...rows, row];

const fieldsOf = (input: object) =>
  Object.keys(input).filter((key) => key !== "institutionId" && key !== "removedLevelIds");

async function saveProgram(viewer: Viewer, input: ProgramInput, old?: Program) {
  checkInstitution(viewer, input.institutionId, old);
  checkCode(mockDb.programs, input.institutionId, input.code, "code", old?.id);
  const { levels, removedLevelIds, ...fields } = input;
  const now = new Date().toISOString();
  const row = ProgramSchema.parse({
    ...fields,
    id: old?.id ?? newId("prg"),
    tenantId: viewer.tenantId,
    createdAt: old?.createdAt ?? now,
    updatedAt: old && old.createdAt > now ? old.createdAt : now,
  });
  const rows = levelRows(row, levels, removedLevelIds);
  mockDb.programs = upsert(mockDb.programs, row);
  mockDb.yearLevels = [...mockDb.yearLevels.filter((level) => level.programId !== row.id), ...rows];
  await appendAudit(viewer, {
    module: "M15",
    action: old ? "m15.program.updated" : "m15.program.created",
    targetType: "program",
    targetId: row.id,
    fields: fieldsOf(input),
  });
  return row;
}

async function saveSubject(viewer: Viewer, input: SubjectInput, old?: Subject) {
  checkInstitution(viewer, input.institutionId, old);
  checkCode(mockDb.subjects, input.institutionId, input.code, "code", old?.id);
  const now = new Date().toISOString();
  const row = SubjectSchema.parse({
    ...input,
    id: old?.id ?? newId("sub"),
    tenantId: viewer.tenantId,
    createdAt: old?.createdAt ?? now,
    updatedAt: old && old.createdAt > now ? old.createdAt : now,
  });
  mockDb.subjects = upsert(mockDb.subjects, row);
  await appendAudit(viewer, {
    module: "M15",
    action: old ? "m15.subject.updated" : "m15.subject.created",
    targetType: "subject",
    targetId: row.id,
    fields: fieldsOf(input),
  });
  return row;
}

export const own = <T extends { readonly id: string; readonly tenantId: string }>(
  rows: readonly T[],
  viewer: Viewer,
  id: string | undefined,
): T => found(ofTenant(rows, viewer.tenantId).find((row) => row.id === id));

export const m15WriteHandlers = [
  writeRoute("post", "/programs", MANAGE, async ({ viewer, request }) =>
    json(await saveProgram(viewer, await readBody(request, ProgramInputSchema)), 201),
  ),
  writeRoute("put", "/programs/:id", MANAGE, async ({ viewer, request, params }) => {
    const input = await readBody(request, ProgramInputSchema);
    return json(await saveProgram(viewer, input, own(mockDb.programs, viewer, params["id"])));
  }),
  writeRoute("post", "/subjects", MANAGE, async ({ viewer, request }) =>
    json(await saveSubject(viewer, await readBody(request, SubjectInputSchema)), 201),
  ),
  writeRoute("put", "/subjects/:id", MANAGE, async ({ viewer, request, params }) => {
    const input = await readBody(request, SubjectInputSchema);
    return json(await saveSubject(viewer, input, own(mockDb.subjects, viewer, params["id"])));
  }),
  writeRoute("post", "/academic-structure", MANAGE, async ({ viewer, request }) => {
    const input = await readBody(request, StructureInputSchema);
    const { institutionId } = input;
    checkInstitution(viewer, institutionId);
    input.programs.forEach((row, i) =>
      checkCode(mockDb.programs, institutionId, row.code, `programs.${i}.code`),
    );
    input.subjects.forEach((row, i) =>
      checkCode(mockDb.subjects, institutionId, row.code, `subjects.${i}.code`),
    );
    const now = new Date().toISOString();
    const base = {
      tenantId: viewer.tenantId,
      institutionId,
      active: true,
      createdAt: now,
      updatedAt: now,
    };
    const programs = input.programs.map(({ levels, ...fields }) => {
      const row = ProgramSchema.parse({ ...base, ...fields, id: newId("prg") });
      mockDb.yearLevels = [
        ...mockDb.yearLevels,
        ...levelRows(
          row,
          levels.map((level) => ({ ...level, id: null })),
          [],
        ),
      ];
      return row;
    });
    const subjects = input.subjects.map((fields) =>
      SubjectSchema.parse({ ...base, ...fields, id: newId("sub") }),
    );
    mockDb.programs = [...mockDb.programs, ...programs];
    mockDb.subjects = [...mockDb.subjects, ...subjects];
    await appendAudit(viewer, {
      module: "M15",
      action: "m15.structure.created",
      targetType: "institution",
      targetId: institutionId,
      fields: ["programs", "subjects"],
    });
    return json({ programs, subjects }, 201);
  }),
];
