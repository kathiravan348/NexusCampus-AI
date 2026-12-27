import { StaffNameSchema, pageSchema } from "@nexus/contracts";
import { skipToken, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useCallback } from "react";
import type { ApiClient } from "../client";
import { queryKeys } from "../keys";
import { NO_PERSIST, useServices } from "../query";
import { inParts } from "./find";
import { useMe } from "./m02";

const StaffNamePage = pageSchema(StaffNameSchema);
type Names = Readonly<Record<string, string>>;

/** An id that brought no answer, for example without a network, is asked for again after this time. */
const ASK_AGAIN_MS = 30_000;

interface Asked {
  readonly at: Map<string, number>;
  waiting: Set<string>;
}
const askedBy = new WeakMap<QueryClient, Map<string, Asked>>();

function askedIn(queryClient: QueryClient, key: readonly unknown[]): Asked {
  const scopes = askedBy.get(queryClient) ?? new Map<string, Asked>();
  askedBy.set(queryClient, scopes);
  const id = JSON.stringify(key);
  const asked = scopes.get(id) ?? { at: new Map(), waiting: new Set() };
  scopes.set(id, asked);
  return asked;
}

/** Collects the ids that one drawing of the screen needs and asks for them together. */
function want(queryClient: QueryClient, client: ApiClient, key: readonly unknown[], id: string) {
  const asked = askedIn(queryClient, key);
  if (Date.now() - (asked.at.get(id) ?? 0) < ASK_AGAIN_MS) return;
  asked.at.set(id, Date.now());
  asked.waiting.add(id);
  if (asked.waiting.size > 1) return;
  setTimeout(() => {
    const ids = [...asked.waiting].sort();
    asked.waiting = new Set();
    inParts(ids, (part) =>
      client.get("/staff-names", StaffNamePage, { ids: part.join(","), pageSize: part.length }),
    ).then(
      (rows) => {
        // Nobody is looking any more, or the person signed out: keep nothing.
        if (!queryClient.getQueryCache().find({ queryKey: key, exact: true })) return;
        const found = Object.fromEntries(rows.map((row) => [row.staffProfileId, row.name]));
        queryClient.setQueryData<Names>(key, (known) => ({ ...known, ...found }));
      },
      () => undefined, // The screen keeps its general word for a colleague.
    );
  }, 0);
}

/**
 * Finds the name of a colleague by staff profile (NEX-916). The answer is `undefined` until the name is there, and
 * for people who are not staff: they are never told a name here, so nothing is asked for them.
 */
export function useStaffProfileNames(): (staffProfileId: string) => string | undefined {
  const queryClient = useQueryClient();
  const { client, scope } = useServices();
  const me = useMe().data;
  const isStaff =
    me !== undefined &&
    (me.permissions.includes("m02.user.read") ||
      me.roleProfiles.some((row) => row.kind === "staff" && row.status === "active"));
  const { data } = useQuery<Names>({
    queryKey: scope ? queryKeys.m02.staffNames(scope) : ["signed-out", "staff-names"],
    queryFn: skipToken,
    meta: NO_PERSIST,
  });
  return useCallback(
    (staffProfileId) => {
      const name = data?.[staffProfileId];
      if (name === undefined && isStaff && scope && staffProfileId !== "") {
        want(queryClient, client, queryKeys.m02.staffNames(scope), staffProfileId);
      }
      return name;
    },
    [client, data, isStaff, queryClient, scope],
  );
}
