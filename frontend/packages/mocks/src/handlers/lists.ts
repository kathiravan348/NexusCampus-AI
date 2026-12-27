import {
  LearnerFilterSchema,
  PersonFilterSchema,
  StaffNameFilterSchema,
  UserFilterSchema,
  type Household,
  type Learner,
  type LearnerFilter,
  type Person,
  type PersonFilter,
  type User,
  type UserFilter,
} from "@nexus/contracts";
import type { z } from "zod";
import { ApiFailure, familyOf, ofTenant, tenantDate, type Viewer } from "../context";
import { mockDb } from "../db";
import { peopleAt } from "./peopleReach";
import { param } from "./route";

/* Filters, words and order of learners and people (NEX-890): the same answers as `m02/lists.py` and `m13/lists.py`. */

const USER_READ = "m02.user.read";
const ID_LISTS: ReadonlySet<string> = new Set(["ids", "personIds", "roleProfileIds"]);
const names = new Intl.Collator("en");

/** Filters of a `GET`; ids are divided by commas and a blank value means no filter. */
function filterOf<T>(url: URL, schema: z.ZodType<T>, keys: readonly string[]): T {
  const raw: Record<string, unknown> = {};
  for (const key of keys) {
    const value = param(url, key);
    if (value !== null) raw[key] = ID_LISTS.has(key) ? value.split(",") : value;
  }
  const parsed = schema.safeParse(raw);
  if (parsed.success) return parsed.data;
  throw new ApiFailure(
    "invalid_request",
    parsed.error.issues.map((issue) => ({ path: issue.path.join("."), message: issue.message })),
  );
}

export const learnerFilter = (url: URL) =>
  filterOf(url, LearnerFilterSchema, [
    "status",
    "institutionId",
    "classGroupId",
    "ids",
    "personIds",
    "roleProfileIds",
    "sort",
  ]);
export const personFilter = (url: URL) =>
  filterOf(url, PersonFilterSchema, ["kind", "ids", "sort"]);

export const userFilter = (url: URL) => filterOf(url, UserFilterSchema, ["status", "ids", "sort"]);

export const staffNameFilter = (url: URL) => filterOf(url, StaffNameFilterSchema, ["ids"]);

/** People whose name the viewer may read; without `m02.user.read` only the own family. */
export const readablePeople = (viewer: Viewer): ReadonlySet<string> =>
  viewer.permissions.has(USER_READ) ? peopleAt(viewer, USER_READ) : familyOf(viewer);

const shownName = (person: Person) => person.preferredName ?? person.legalName;

/** Every word occurs in one of the texts. */
function hasWords(search: string, texts: readonly (string | null | undefined)[]): boolean {
  const all = texts.map((text) => text?.toLowerCase() ?? "");
  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  return words.every((word) => all.some((text) => text.includes(word)));
}

/** Rows in the order of `sort`; rows without a value come last and equal ones in the order of their id. */
function ordered<T extends { id: string }>(
  rows: readonly T[],
  sort: string,
  value: (row: T) => string | undefined,
): T[] {
  const turn = sort.startsWith("-") ? -1 : 1;
  const byId = (a: T, b: T) => (a.id < b.id ? -1 : 1);
  return rows
    .map((row) => ({ row, key: value(row) }))
    .sort((a, b) => {
      if (a.key === undefined || b.key === undefined) {
        return a.key === b.key ? byId(a.row, b.row) : a.key === undefined ? 1 : -1;
      }
      return turn * names.compare(a.key, b.key) || byId(a.row, b.row);
    })
    .map(({ row }) => row);
}

export function narrowPeople(
  viewer: Viewer,
  rows: readonly Person[],
  wanted: PersonFilter & { search?: string },
): readonly Person[] {
  const { kind, ids, sort, search } = wanted;
  let found = rows;
  if (kind !== undefined) {
    const holders = new Set(
      ofTenant(mockDb.roleProfiles, viewer.tenantId)
        .filter((row) => row.kind === kind && row.status === "active")
        .map((row) => row.personId),
    );
    found = found.filter((row) => holders.has(row.id));
  }
  if (ids !== undefined) found = found.filter((row) => ids.includes(row.id));
  if (search !== undefined) {
    found = found.filter((row) => hasWords(search, [row.legalName, row.preferredName]));
  }
  return sort === undefined ? found : ordered(found, sort, shownName);
}

export function narrowLearners(
  viewer: Viewer,
  rows: readonly Learner[],
  wanted: LearnerFilter & { search?: string },
): readonly Learner[] {
  const { status, institutionId, classGroupId, ids, personIds, roleProfileIds, sort, search } =
    wanted;
  let found = rows;
  if (status !== undefined) found = found.filter((row) => row.status === status);
  if (institutionId !== undefined) {
    found = found.filter((row) => row.institutionId === institutionId);
  }
  if (classGroupId !== undefined) {
    const today = tenantDate(viewer.tenantId);
    const nowIn = new Set(
      ofTenant(mockDb.enrolments, viewer.tenantId)
        .filter((row) => row.classGroupId === classGroupId)
        .filter((row) => row.effectiveTo === null || row.effectiveTo >= today)
        .map((row) => row.learnerId),
    );
    found = found.filter((row) => nowIn.has(row.id));
  }
  if (ids !== undefined) found = found.filter((row) => ids.includes(row.id));
  if (personIds !== undefined) found = found.filter((row) => personIds.includes(row.personId));
  if (roleProfileIds !== undefined) {
    found = found.filter((row) => roleProfileIds.includes(row.roleProfileId));
  }
  if (search === undefined && sort === undefined) return found;

  // A name the viewer may not read is neither found nor used for the order.
  const readable = readablePeople(viewer);
  const people = new Map(
    ofTenant(mockDb.people, viewer.tenantId)
      .filter((row) => readable.has(row.id))
      .map((row) => [row.id, row]),
  );
  if (search !== undefined) {
    found = found.filter((row) => {
      const person = people.get(row.personId);
      return hasWords(search, [row.learnerNumber, person?.legalName, person?.preferredName]);
    });
  }
  if (sort === undefined) return found;
  return ordered(found, sort, (row) => {
    if (sort.endsWith("number")) return row.learnerNumber;
    if (sort.endsWith("admitted")) return row.admissionDate;
    const person = people.get(row.personId);
    return person && shownName(person);
  });
}

/** `rows` holds only accounts of people whose name the viewer may read. */
export function narrowUsers(
  viewer: Viewer,
  rows: readonly User[],
  wanted: UserFilter & { search?: string },
): readonly User[] {
  const { status, ids, sort, search } = wanted;
  const people = new Map(ofTenant(mockDb.people, viewer.tenantId).map((row) => [row.id, row]));
  let found = rows;
  if (status !== undefined) found = found.filter((row) => row.status === status);
  if (ids !== undefined) found = found.filter((row) => ids.includes(row.id));
  if (search !== undefined) {
    found = found.filter((row) => {
      const person = people.get(row.personId);
      return hasWords(search, [person?.legalName, person?.preferredName, row.email]);
    });
  }
  if (sort === undefined) return found;
  return ordered(found, sort, (row) => {
    if (sort.endsWith("lastSignIn")) return row.lastSignInAt ?? undefined;
    const person = people.get(row.personId);
    return person && shownName(person);
  });
}

/** Families whose name, or that of a member the viewer may read, holds every word; in the order of their name. */
export function findHouseholds(
  viewer: Viewer,
  rows: readonly Household[],
  search: string,
): readonly Household[] {
  const readable = readablePeople(viewer);
  const named = new Set(
    ofTenant(mockDb.people, viewer.tenantId)
      .filter((row) => readable.has(row.id) && hasWords(search, [row.legalName, row.preferredName]))
      .map((row) => row.id),
  );
  const found = rows.filter(
    (row) =>
      hasWords(search, [row.name]) ||
      [...row.learnerPersonIds, ...row.guardianPersonIds].some((id) => named.has(id)),
  );
  return ordered(found, "name", (row) => row.name);
}
