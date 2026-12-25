import { BusManifestSchema, type BusTransferInput, type BusManifest } from "@nexus/contracts";
import { useQueryClient } from "@tanstack/react-query";
import { queryKeys } from "../keys";
import { idempotencyHeaders, useOutboxMutation } from "../mutation";
import { useServices, useScopedQuery, NO_PERSIST } from "../query";
import { useOnlineWrite } from "./m52-writes";
const path = (id: string) => "/transport-trips/" + encodeURIComponent(id);
export function useBusManifest(id: string, manager: boolean) {
  return useScopedQuery(
    (s) => queryKeys.m52.manifest(s, id, manager),
    (c, signal) =>
      c.get(path(id) + (manager ? "/breakdown" : "/transfer"), BusManifestSchema, {}, { signal }),
    true,
    manager ? NO_PERSIST : undefined,
  );
}
export function useReplaceBus(id: string) {
  return useOnlineWrite(
    "POST",
    (assignmentId: string) => ({ path: path(id) + "/breakdown", body: { assignmentId } }),
    BusManifestSchema,
    (s) => queryKeys.m52.trips(s, null).slice(0, -2),
  );
}
export function useConfirmTransfer() {
  const qc = useQueryClient();
  const { scope } = useServices();
  return useOutboxMutation<BusTransferInput, BusManifest>({
    moduleId: "M52",
    operation: "bus.transfer",
    mergeRule: "append-only",
    priority: "high",
    send: async (c, body, key) => {
      const view = await c.send("POST", "/bus-transfers", body, BusManifestSchema, {
        headers: idempotencyHeaders(key),
      });
      if (scope)
        await qc.invalidateQueries({ queryKey: queryKeys.m52.trips(scope, null).slice(0, -2) });
      return view;
    },
  });
}
