import {
  LeaderChoices,
  LeaderList,
  LeaderReceipt,
  LeaderPending,
  type LeaderSetupInput,
  type LeaderProposalInput,
  pageSchema,
  PAGE_SIZE_MAX,
} from "@nexus/contracts";
import { useQueryClient, useMutation } from "@tanstack/react-query";
import { queryKeys } from "../keys";
import { idempotencyHeaders, useOutboxMutation } from "../mutation";
import { useScopedQuery, useServices } from "../query";

const trip = (id: string) => "/transport-trips/" + encodeURIComponent(id);
const all = { pageSize: PAGE_SIZE_MAX };
const pages = pageSchema(LeaderList);
const reviews = pageSchema(LeaderPending);
export function useLeaderSetup(id: string | null) {
  return useScopedQuery(
    (s) => queryKeys.m52.leader(s, id),
    (c, signal) => c.get(trip(id ?? "") + "/leader", LeaderChoices, {}, { signal }),
    !!id,
  );
}
export function useLeaderLists() {
  return useScopedQuery(queryKeys.m52.lists, (c, signal) =>
    c.get("/bus-leader-lists", pages, all, { signal }),
  );
}
export function useLeaderReview(id: string) {
  return useScopedQuery(
    (s) => queryKeys.m52.reviews(s, id),
    (c, signal) => c.get(trip(id) + "/leader-review", reviews, all, { signal }),
  );
}
export function useLeaderAction() {
  const { client, scope } = useServices();
  const qc = useQueryClient();
  return useMutation({
    retry: false,
    networkMode: "always",
    mutationFn: async (
      action: { tripId: string; input: LeaderSetupInput } | { markId: string; deviceId: string },
    ) => {
      if (!scope || !navigator.onLine) throw new Error("Connect to save");
      const headers = idempotencyHeaders(crypto.randomUUID());
      if ("input" in action)
        await client.send("POST", trip(action.tripId) + "/leader", action.input, LeaderChoices, {
          headers,
        });
      else
        await client.send(
          "POST",
          "/bus-leader-marks/" + encodeURIComponent(action.markId) + "/confirm",
          { deviceId: action.deviceId },
          LeaderReceipt,
          { headers },
        );
      await qc.invalidateQueries({ queryKey: queryKeys.m52.lists(scope).slice(0, -1) });
    },
  });
}
export function useProposeBoarding() {
  const qc = useQueryClient();
  const { scope } = useServices();
  return useOutboxMutation<LeaderProposalInput, { id: string }>({
    moduleId: "M52",
    operation: "leader.mark",
    priority: "high",
    mergeRule: "append-only",
    send: async (client, body, key) => {
      const saved = await client.send("POST", "/bus-leader-marks", body, LeaderReceipt, {
        headers: idempotencyHeaders(key),
      });
      if (scope) await qc.invalidateQueries({ queryKey: queryKeys.m52.lists(scope) });
      return saved;
    },
  });
}
