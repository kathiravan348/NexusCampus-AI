import {
  ClearanceSchema,
  ArrivalSchema,
  type InspectionInput,
  PAGE_SIZE_MAX,
  pageSchema,
} from "@nexus/contracts";
import { useQueryClient } from "@tanstack/react-query";
import { queryKeys } from "../keys";
import { idempotencyHeaders, useOutboxMutation } from "../mutation";
import { useScopedQuery, useServices } from "../query";

const arrivals = pageSchema(ArrivalSchema);
export function useBusArrivals(id: string, enabled: boolean) {
  return useScopedQuery(
    (s) => queryKeys.m52.arrivals(s, id),
    (c, signal) =>
      c.get(
        "/attendance-sessions/" + encodeURIComponent(id) + "/bus-arrivals",
        arrivals,
        { pageSize: PAGE_SIZE_MAX },
        { signal },
      ),
    enabled,
  );
}
export function useClearance(id: string) {
  return useScopedQuery(
    (s) => queryKeys.m52.clearance(s, id),
    (c, signal) =>
      c.get(
        "/transport-trips/" + encodeURIComponent(id) + "/clearance",
        ClearanceSchema,
        {},
        { signal },
      ),
  );
}
export function useInspectBus() {
  const qc = useQueryClient();
  const { scope } = useServices();
  return useOutboxMutation<InspectionInput, { cleared: boolean }>({
    moduleId: "M52",
    operation: "bus.inspection",
    mergeRule: "append-only",
    priority: "high",
    send: async (c, body, key) => {
      const result = await c.send("POST", "/bus-inspections", body, ClearanceSchema, {
        headers: idempotencyHeaders(key),
      });
      if (scope)
        await qc.invalidateQueries({ queryKey: queryKeys.m52.clearance(scope, body.tripId) });
      return result;
    },
  });
}
