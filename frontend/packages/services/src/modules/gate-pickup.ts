import {
  GateAttemptSchema,
  GatePickupSchema,
  GateReceiptSchema,
  GateReleaseSchema,
  pageSchema,
  type GateAttempt,
  type GateReceipt,
  type GateRelease,
} from "@nexus/contracts";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { queryKeys } from "../keys";
import { NO_PERSIST, useServices } from "../query";
import { idempotencyHeaders, useOutboxMutation } from "../mutation";
import { useOnlineWrite } from "./m52-writes";
const pageOfRows = pageSchema(GatePickupSchema);
export function useGatePickups(page: number, online: boolean) {
  const { client, scope } = useServices();
  return useQuery({
    queryKey: scope ? [...queryKeys.m60.pickups(scope), page] : ["signed-out"],
    queryFn: ({ signal }) =>
      client.get("/gate-pickups", pageOfRows, { page, pageSize: 25 }, { signal }),
    enabled: !!scope && online,
    meta: NO_PERSIST,
    staleTime: 0,
    gcTime: 0,
    refetchInterval: 15000,
    retry: false,
  });
}
export function useGateRelease() {
  return useOnlineWrite(
    "POST",
    (body: GateRelease) => ({ path: "/gate-pickups/release", body: GateReleaseSchema.parse(body) }),
    GateReceiptSchema,
    queryKeys.m60.pickups,
  );
}
export function useGateAttempt() {
  const { scope } = useServices();
  const qc = useQueryClient();
  return useOutboxMutation<GateAttempt, GateReceipt>({
    moduleId: "M60",
    operation: "pickup.attempt",
    mergeRule: "append-only",
    priority: "high",
    send: async (client, body, key) => {
      const result = await client.send(
        "POST",
        "/gate-pickups/attempt",
        GateAttemptSchema.parse(body),
        GateReceiptSchema,
        { headers: idempotencyHeaders(key) },
      );
      if (scope) await qc.invalidateQueries({ queryKey: queryKeys.m60.pickups(scope) });
      return result;
    },
  });
}
