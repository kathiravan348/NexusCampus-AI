import {
  LIST_IDS_MAX,
  LearnerSchema,
  PersonSchema,
  UserSchema,
  pageSchema,
  type Learner,
  type LearnerFilter,
  type Page,
  type Person,
  type PersonFilter,
  type User,
  type UserFilter,
} from "@nexus/contracts";
import { useMemo } from "react";
import type { ApiClient, Parser } from "../client";
import { queryKeys } from "../keys";
import { NO_PERSIST, useScopedQuery } from "../query";

/* Learners and people one page at a time, by typed words or by id (NEX-891). A screen loads only what it shows. */

const LearnerPage = pageSchema(LearnerSchema);
const PeoplePage = pageSchema(PersonSchema);
const UserPage = pageSchema(UserSchema);
/** Typed words are not kept for long and never written to the device. */
export const SEARCH = { keepPrevious: true, gcTime: 5 * 60 * 1000 } as const;

export interface Paged {
  readonly search?: string;
  readonly page?: number;
  readonly pageSize?: number;
}
export type LearnerListQuery = LearnerFilter & Paged;
export type PersonListQuery = PersonFilter & Paged;
export type UserListQuery = UserFilter & Paged;

type ListQuery = LearnerListQuery | PersonListQuery | UserListQuery;

/** Typed words go in a body, so that no name stands in an address; everything else is a plain `GET`. */
export function readList<T>(
  c: ApiClient,
  path: string,
  schema: Parser<T>,
  wanted: ListQuery,
  signal: AbortSignal,
) {
  const { search, ...rest } = wanted;
  const words = search?.trim();
  if (words)
    return c.send("POST", `${path}/search`, { ...rest, search: words }, schema, { signal });
  const params = Object.entries(rest).map(([key, value]) => [
    key,
    Array.isArray(value) ? value.join(",") : value,
  ]);
  return c.get(path, schema, Object.fromEntries(params), { signal });
}

export function useLearnerPage(wanted: LearnerListQuery, enabled = true) {
  const typed = Boolean(wanted.search?.trim());
  return useScopedQuery<Page<Learner>>(
    (s) => queryKeys.m13.learnerPage(s, wanted),
    (c, signal) => readList(c, "/learners", LearnerPage, wanted, signal),
    enabled,
    typed ? NO_PERSIST : undefined,
    typed ? SEARCH : { keepPrevious: true },
  );
}

export function usePeoplePage(wanted: PersonListQuery, enabled = true) {
  const typed = Boolean(wanted.search?.trim());
  return useScopedQuery<Page<Person>>(
    (s) => queryKeys.m02.peoplePage(s, wanted),
    (c, signal) => readList(c, "/people", PeoplePage, wanted, signal),
    enabled,
    typed ? NO_PERSIST : undefined,
    typed ? SEARCH : { keepPrevious: true },
  );
}

export function useUserPage(wanted: UserListQuery, enabled = true) {
  const typed = Boolean(wanted.search?.trim());
  return useScopedQuery<Page<User>>(
    (s) => queryKeys.m02.userPage(s, wanted),
    (c, signal) => readList(c, "/users", UserPage, wanted, signal),
    enabled,
    typed ? NO_PERSIST : undefined,
    typed ? SEARCH : { keepPrevious: true },
  );
}

export type Ids = readonly (string | null | undefined)[];

/** Each id once, in a steady order, so that the same rows share one answer. */
export function useIds(ids: Ids): string[] {
  const joined = [...new Set(ids.filter((id): id is string => Boolean(id)))].sort().join(",");
  return useMemo(() => (joined === "" ? [] : joined.split(",")), [joined]);
}

export async function inParts<T>(
  ids: readonly string[],
  ask: (part: string[]) => Promise<Page<T>>,
) {
  const parts: string[][] = [];
  for (let i = 0; i < ids.length; i += LIST_IDS_MAX) parts.push(ids.slice(i, i + LIST_IDS_MAX));
  return (await Promise.all(parts.map(ask))).flatMap((page) => page.items);
}

export const personName = (person: Person): string => person.preferredName ?? person.legalName;

export interface Found<T> {
  readonly byId: ReadonlyMap<string, T>;
  /** Nothing to show yet; false when there was nothing to ask for. */
  readonly isLoading: boolean;
  /** Some of the wanted rows may still be on their way. */
  readonly isUpdating: boolean;
  readonly isError: boolean;
  readonly error: Error | null;
  readonly refetch: () => Promise<unknown>;
}

const wholePart = { pageSize: LIST_IDS_MAX } as const;

/** The people with these ids whom the viewer may see; blank and repeated ids are ignored. */
export function usePeopleByIds(ids: Ids, enabled = true): Found<Person> {
  const wanted = useIds(ids);
  const { data, isLoading, isPlaceholderData, isError, error, refetch } = useScopedQuery<Person[]>(
    (s) => queryKeys.m02.peopleByIds(s, wanted),
    (c, signal) =>
      inParts(wanted, (part) =>
        readList(c, "/people", PeoplePage, { ids: part, ...wholePart }, signal),
      ),
    enabled && wanted.length > 0,
    undefined,
    { keepPrevious: true },
  );
  const byId = useMemo(() => new Map((data ?? []).map((row) => [row.id, row])), [data]);
  const isUpdating = enabled && wanted.length > 0 && (isLoading || isPlaceholderData);
  return { byId, isLoading, isUpdating, isError, error, refetch };
}

/** Names of the accounts with these ids: the person's, or the email where the person may not be read. */
export function useNamesOfUsers(ids: Ids, enabled = true): ReadonlyMap<string, string> {
  const wanted = useIds(ids);
  const { data } = useScopedQuery<User[]>(
    (s) => queryKeys.m02.usersByIds(s, wanted),
    (c, signal) =>
      inParts(wanted, (part) =>
        readList(c, "/users", UserPage, { ids: part, ...wholePart }, signal),
      ),
    enabled && wanted.length > 0,
    undefined,
    { keepPrevious: true },
  );
  const { byId } = usePeopleByIds((data ?? []).map((user) => user.personId));
  return useMemo(() => {
    const nameOf = (user: User) => {
      const person = byId.get(user.personId);
      return person ? personName(person) : user.email;
    };
    return new Map((data ?? []).map((user) => [user.id, nameOf(user)]));
  }, [data, byId]);
}

/** Which id is known: the learner's own, the person's or that of the learner profile. */
export type LearnerIdKind = "ids" | "personIds" | "roleProfileIds";

/** The learners with these ids whom the viewer may see, by learner id. */
export function useLearnersByIds(
  ids: Ids,
  enabled = true,
  kind: LearnerIdKind = "ids",
): Found<Learner> {
  const wanted = useIds(ids);
  const { data, isLoading, isPlaceholderData, isError, error, refetch } = useScopedQuery<Learner[]>(
    (s) => queryKeys.m13.learnersByIds(s, kind, wanted),
    (c, signal) =>
      inParts(wanted, (part) =>
        readList(c, "/learners", LearnerPage, { [kind]: part, ...wholePart }, signal),
      ),
    enabled && wanted.length > 0,
    undefined,
    { keepPrevious: true },
  );
  const byId = useMemo(() => new Map((data ?? []).map((row) => [row.id, row])), [data]);
  const isUpdating = enabled && wanted.length > 0 && (isLoading || isPlaceholderData);
  return { byId, isLoading, isUpdating, isError, error, refetch };
}

const KEY_OF = { ids: "id", personIds: "personId", roleProfileIds: "roleProfileId" } as const;

export interface LearnerNames {
  /**
   * Name by the id that was asked for, or the learner number where the viewer may not read the name. A name that is
   * still on its way is missing.
   */
  readonly names: ReadonlyMap<string, string>;
  readonly learners: ReadonlyMap<string, Learner>;
  readonly people: ReadonlyMap<string, Person>;
  readonly isLoading: boolean;
  readonly isUpdating: boolean;
  readonly isError: boolean;
  readonly error: Error | null;
}

/** Names for the learners on the screen, e.g. `kind` "roleProfileIds" for borrowers. */
export function useNamesOfLearners(
  ids: Ids,
  enabled = true,
  kind: LearnerIdKind = "ids",
): LearnerNames {
  const learners = useLearnersByIds(ids, enabled, kind);
  const people = usePeopleByIds(
    [...learners.byId.values()].map((row) => row.personId),
    enabled,
  );
  const names = useMemo(() => {
    const found = new Map<string, string>();
    for (const row of learners.byId.values()) {
      const person = people.byId.get(row.personId);
      if (person || !people.isUpdating) {
        found.set(row[KEY_OF[kind]], person ? personName(person) : row.learnerNumber);
      }
    }
    return found;
  }, [learners.byId, people.byId, people.isUpdating, kind]);
  return {
    names,
    learners: learners.byId,
    people: people.byId,
    isLoading: learners.isLoading || people.isLoading,
    isUpdating: learners.isUpdating || people.isUpdating,
    isError: learners.isError || people.isError,
    error: learners.error ?? people.error,
  };
}
