import {
  ClassGroupSchema,
  PAGE_SIZE_MAX,
  ProgramSchema,
  StructureResultSchema,
  SubjectOfferingSchema,
  SubjectSchema,
  YearLevelSchema,
  pageSchema,
  type ClassGroupInput,
  type ProgramInput,
  type StructureInput,
  type SubjectInput,
} from "@nexus/contracts";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { Parser } from "../client";
import { queryKeys } from "../keys";
import { useScopedQuery, useServices } from "../query";
import { useSession } from "../session";

const all = { pageSize: PAGE_SIZE_MAX };
const ProgramPage = pageSchema(ProgramSchema);
const YearLevelPage = pageSchema(YearLevelSchema);
const ClassGroupPage = pageSchema(ClassGroupSchema);
const SubjectPage = pageSchema(SubjectSchema);
const SubjectOfferingPage = pageSchema(SubjectOfferingSchema);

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

export function useSubjectOfferings(academicYearId: string | null = null) {
  return useScopedQuery(
    (s) => queryKeys.m15.subjectOfferings(s, academicYearId),
    (c, signal) =>
      c.get("/subject-offerings", SubjectOfferingPage, { ...all, academicYearId }, { signal }),
  );
}

/** One online write (M15, L1) that refreshes everything of M15 for the session. */
function useStructureWrite<Input, Output>(
  request: (input: Input) => { method: "POST" | "PUT"; path: string; body: unknown },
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

export function useCreateClassGroup() {
  return useStructureWrite(
    (body: ClassGroupInput) => ({ method: "POST", path: "/class-groups", body }),
    ClassGroupSchema,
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
