import {
  ClassGroupCopyResultSchema,
  ClassGroupSchema,
  LIST_IDS_MAX,
  PAGE_SIZE_MAX,
  ProgramSchema,
  StructureResultSchema,
  SubjectOfferingSchema,
  SubjectOfferingsResultSchema,
  SubjectSchema,
  TeacherSchema,
  YearLevelSchema,
  pageSchema,
  type ClassGroupCopyInput,
  type ClassGroupInput,
  type ProgramInput,
  type StructureInput,
  type SubjectInput,
  type SubjectOffering,
  type SubjectOfferingUpdate,
  type SubjectOfferingsInput,
} from "@nexus/contracts";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { Parser } from "../client";
import { queryKeys } from "../keys";
import { useScopedQuery, useServices } from "../query";
import { useSession } from "../session";
import { inParts, useIds, type Ids } from "./find";

const all = { pageSize: PAGE_SIZE_MAX };
const ProgramPage = pageSchema(ProgramSchema);
const YearLevelPage = pageSchema(YearLevelSchema);
const ClassGroupPage = pageSchema(ClassGroupSchema);
const SubjectPage = pageSchema(SubjectSchema);
const SubjectOfferingPage = pageSchema(SubjectOfferingSchema);
const TeacherPage = pageSchema(TeacherSchema);
const NoContent = { parse: () => null };

export function usePrograms() {
  return useScopedQuery(queryKeys.m15.programs, (c, signal) =>
    c.get("/programs", ProgramPage, all, { signal }),
  );
}

export function useYearLevels() {
  return useScopedQuery(queryKeys.m15.yearLevels, (c, signal) =>
    c.get("/year-levels", YearLevelPage, all, { signal }),
  );
}

export function useClassGroups() {
  return useScopedQuery(queryKeys.m15.classGroups, (c, signal) =>
    c.get("/class-groups", ClassGroupPage, all, { signal }),
  );
}

export function useSubjects() {
  return useScopedQuery(queryKeys.m15.subjects, (c, signal) =>
    c.get("/subjects", SubjectPage, all, { signal }),
  );
}

export function useSubjectOfferings(
  academicYearId: string | null = null,
  classGroupId: string | null = null,
  enabled = true,
) {
  const filter = classGroupId === null ? { academicYearId } : { academicYearId, classGroupId };
  return useScopedQuery(
    (s) => queryKeys.m15.subjectOfferings(s, academicYearId, classGroupId),
    (c, signal) =>
      c.get("/subject-offerings", SubjectOfferingPage, { ...all, ...filter }, { signal }),
    enabled,
  );
}

/** The offerings with these ids. A large institution has too many to read them all (NEX-908). */
export function useSubjectOfferingsByIds(ids: Ids, enabled = true) {
  const wanted = useIds(ids);
  return useScopedQuery<SubjectOffering[]>(
    (s) => queryKeys.m15.subjectOfferingsByIds(s, wanted),
    (c, signal) =>
      inParts(wanted, (part) =>
        c.get(
          "/subject-offerings",
          SubjectOfferingPage,
          { ids: part.join(","), pageSize: LIST_IDS_MAX },
          { signal },
        ),
      ),
    enabled && wanted.length > 0,
  );
}

/** Current staff who can be given a class; `enabled` = the viewer manages the structure. */
export function useTeachers(enabled = true) {
  return useScopedQuery(
    queryKeys.m15.teachers,
    (c, signal) => c.get("/teachers", TeacherPage, all, { signal }),
    enabled,
  );
}

/** One online write (M15, L1) that refreshes everything of M15 for the session. */
function useStructureWrite<Input, Output>(
  request: (input: Input) => { method: "POST" | "PUT" | "DELETE"; path: string; body?: unknown },
  schema: Parser<Output>,
) {
  const { client } = useServices();
  const { session } = useSession();
  const qc = useQueryClient();
  return useMutation<Output, Error, Input>({
    mutationFn: (input) => {
      const { method, path, body } = request(input);
      return client.send(method, path, body, schema);
    },
    onSuccess: async () => {
      if (!session) return;
      await qc.invalidateQueries({ queryKey: queryKeys.m15.programs(session).slice(0, -1) });
    },
  });
}

/** `id` null creates; else the row with that id is replaced. */
const saveAt = <T>(leaf: string, { id, input }: { id: string | null; input: T }) =>
  id === null
    ? ({ method: "POST", path: leaf, body: input } as const)
    : ({ method: "PUT", path: `${leaf}/${encodeURIComponent(id)}`, body: input } as const);

export function useSaveClassGroup() {
  return useStructureWrite(
    (save: { id: string | null; input: ClassGroupInput }) => saveAt("/class-groups", save),
    ClassGroupSchema,
  );
}

/** Copies class groups into another year, all or none. */
export function useCopyClassGroups() {
  return useStructureWrite(
    (body: ClassGroupCopyInput) => ({ method: "POST", path: "/class-groups/copy", body }),
    ClassGroupCopyResultSchema,
  );
}

/** Gives subjects to a class group, all or none. */
export function useAddSubjectOfferings() {
  return useStructureWrite(
    (body: SubjectOfferingsInput) => ({ method: "POST", path: "/subject-offerings", body }),
    SubjectOfferingsResultSchema,
  );
}

export function useUpdateSubjectOffering() {
  return useStructureWrite(
    (save: { id: string; input: SubjectOfferingUpdate }) => saveAt("/subject-offerings", save),
    SubjectOfferingSchema,
  );
}

export function useRemoveSubjectOffering() {
  return useStructureWrite(
    (id: string) => ({ method: "DELETE", path: `/subject-offerings/${encodeURIComponent(id)}` }),
    NoContent,
  );
}

/** Creates or replaces a program with all its year levels, in order. */
export function useSaveProgram() {
  return useStructureWrite(
    (save: { id: string | null; input: ProgramInput }) => saveAt("/programs", save),
    ProgramSchema,
  );
}

export function useSaveSubject() {
  return useStructureWrite(
    (save: { id: string | null; input: SubjectInput }) => saveAt("/subjects", save),
    SubjectSchema,
  );
}

/** Adds the programs and subjects of a starter template, all or none. */
export function useAddStructure() {
  return useStructureWrite(
    (body: StructureInput) => ({ method: "POST", path: "/academic-structure", body }),
    StructureResultSchema,
  );
}
