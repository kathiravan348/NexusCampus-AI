import { ArrivalCheckSchema, pageSchema } from "@nexus/contracts";
import { useScopedQuery, NO_PERSIST } from "../query";
import { queryKeys } from "../keys";
const schema = pageSchema(ArrivalCheckSchema);
export function useArrivalCheck(sessionId: string, page: number, enabled: boolean) {
  return useScopedQuery(
    (s) => [...queryKeys.m17.arrivalCheck(s, sessionId), page],
    (c, signal) =>
      c.get(
        "/attendance-sessions/" + encodeURIComponent(sessionId) + "/arrival-check",
        schema,
        { page, pageSize: 50 },
        { signal },
      ),
    enabled,
    NO_PERSIST,
  );
}
