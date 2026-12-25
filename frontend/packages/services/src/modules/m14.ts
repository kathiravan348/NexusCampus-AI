import {
  AuthorisedPickupSchema,
  GuardianRelationshipViewSchema,
  HouseholdSchema,
  FamilySavedSchema,
  FamilyPaperSchema,
  type FamilyPaperInput,
  type FamilyWrite,
  PAGE_SIZE_MAX,
  pageSchema,
} from "@nexus/contracts";
import { queryKeys } from "../keys";
import { useScopedQuery, useServices } from "../query";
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
        qc.invalidateQueries({ queryKey: queryKeys.m14.households(session).slice(0, -1) }),
        qc.invalidateQueries({ queryKey: queryKeys.m02.people(session) }),
      ]);
    },
  });
}

const all = { pageSize: PAGE_SIZE_MAX };
const HouseholdPage = pageSchema(HouseholdSchema);
const GuardianRelationshipViewPage = pageSchema(GuardianRelationshipViewSchema);
const AuthorisedPickupPage = pageSchema(AuthorisedPickupSchema);

export function useHouseholds() {
  return useScopedQuery(queryKeys.m14.households, (c, signal) =>
    c.get("/households", HouseholdPage, all, { signal }),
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
