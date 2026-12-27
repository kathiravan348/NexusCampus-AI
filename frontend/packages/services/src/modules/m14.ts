import {
  AuthorisedPickupSchema,
  GuardianRelationshipViewSchema,
  HouseholdSchema,
  FamilySavedSchema,
  FamilyPaperSchema,
  type FamilyPaperInput,
  type FamilyWrite,
  type Household,
  type Page,
  PAGE_SIZE_MAX,
  pageSchema,
} from "@nexus/contracts";
import { queryKeys } from "../keys";
import { NO_PERSIST, useScopedQuery, useServices } from "../query";
import { SEARCH, readList, type Paged } from "./find";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useSession } from "../session";

/** Keep print-only contact information out of query and mutation caches. */
export function useFamilyPaper() {
  const { client } = useServices();
  return async (body: FamilyPaperInput) => {
    if (!navigator.onLine) throw new Error("Offline");
    return client.send("POST", "/family-print", body, FamilyPaperSchema);
  };
}
export function useFamilyWrite() {
  const { client } = useServices();
  const qc = useQueryClient();
  const { session } = useSession();
  return useMutation({
    networkMode: "always",
    mutationFn: ({ kind, id, body }: FamilyWrite) => {
      if (!navigator.onLine) throw new Error("Offline");
      const suffix = id ? "/" + encodeURIComponent(id) : "";
      return client.send(
        id && kind !== "lift" ? "PUT" : "POST",
        kind === "lift"
          ? "/guardian-relationships" + suffix + "/lift-restriction"
          : "/" + kind + suffix,
        body,
        FamilySavedSchema,
      );
    },
    onSuccess: async () => {
      if (!session) return;
      await Promise.all([
        qc.invalidateQueries({ queryKey: queryKeys.m14.households(session, null).slice(0, -2) }),
        qc.invalidateQueries({ queryKey: queryKeys.m02.people(session) }),
      ]);
    },
  });
}

const all = { pageSize: PAGE_SIZE_MAX };
const HouseholdPage = pageSchema(HouseholdSchema);
const GuardianRelationshipViewPage = pageSchema(GuardianRelationshipViewSchema);
const AuthorisedPickupPage = pageSchema(AuthorisedPickupSchema);

/** Families one page at a time; typed words are names, so they travel in a body and are not kept (NEX-893). */
export function useHouseholdPage(wanted: Paged) {
  const typed = Boolean(wanted.search?.trim());
  return useScopedQuery<Page<Household>>(
    (s) => queryKeys.m14.households(s, wanted),
    (c, signal) => readList(c, "/households", HouseholdPage, wanted, signal),
    true,
    typed ? NO_PERSIST : undefined,
    typed ? SEARCH : { keepPrevious: true },
  );
}

export function useGuardianRelationships(learnerPersonId: string | null = null) {
  return useScopedQuery(
    (s) => queryKeys.m14.guardianRelationships(s, learnerPersonId),
    (c, signal) =>
      c.get(
        "/guardian-relationships",
        GuardianRelationshipViewPage,
        { ...all, learnerPersonId },
        { signal },
      ),
  );
}

export function useAuthorisedPickups(learnerPersonId: string | null = null) {
  return useScopedQuery(
    (s) => queryKeys.m14.authorisedPickups(s, learnerPersonId),
    (c, signal) =>
      c.get("/authorised-pickups", AuthorisedPickupPage, { ...all, learnerPersonId }, { signal }),
  );
}
