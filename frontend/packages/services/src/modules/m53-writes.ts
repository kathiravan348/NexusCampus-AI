import {
  HostelBlockSchema,
  HostelRoomSchema,
  BedAllocationSchema,
  MessSubscriptionSchema,
  OutPassSchema,
  AllocationSuggestionSchema,
  RollCallSchema,
  RollCallMarkSchema,
  type HostelBlockInput,
  type HostelRoomInput,
  type BedAllocationInput,
  type BedAllocationEndInput,
  type MessSubscriptionInput,
  type OutPassRequestInput,
  type OutPassDecisionInput,
  type AllocationSuggestionDecisionInput,
  type RollCallInput,
  type RollCallMarkInput,
  type RollCall,
  type RollCallMark,
} from "@nexus/contracts";
import { useMutation, useQueryClient, type QueryKey } from "@tanstack/react-query";
import type { Parser } from "../client";
import { queryKeys, type KeyScope } from "../keys";
import { idempotencyHeaders, useOutboxMutation } from "../mutation";
import { useServices } from "../query";

function useOnlineWrite<T, R>(
  method: "POST" | "PATCH",
  request: (vars: T) => { path: string; body?: unknown },
  schema: Parser<R>,
  prefix: (scope: KeyScope) => QueryKey,
) {
  const { client, scope } = useServices();
  const qc = useQueryClient();
  return useMutation({
    networkMode: "always",
    retry: false,
    mutationFn: async (vars: T) => {
      if (!scope) throw new Error("Sign in before writing");
      if (typeof navigator !== "undefined" && !navigator.onLine) throw new Error("Connect to save");
      const { path, body } = request(vars);
      const result = await client.send(method, path, body, schema, {
        headers: idempotencyHeaders(globalThis.crypto.randomUUID()),
      });
      await qc.invalidateQueries({ queryKey: prefix(scope) });
      return result;
    },
  });
}

export function useAddBlock() {
  return useOnlineWrite(
    "POST",
    (body: HostelBlockInput) => ({ path: "/hostel-blocks", body }),
    HostelBlockSchema,
    (scope) => queryKeys.m53.blocks(scope, null).slice(0, -1),
  );
}

export function useUpdateBlock() {
  return useOnlineWrite(
    "PATCH",
    ({ blockId, input }: { blockId: string; input: HostelBlockInput }) => ({
      path: `/hostel-blocks/${encodeURIComponent(blockId)}`,
      body: input,
    }),
    HostelBlockSchema,
    (scope) => queryKeys.m53.blocks(scope, null).slice(0, -1),
  );
}

export function useAddRoom() {
  return useOnlineWrite(
    "POST",
    (body: HostelRoomInput) => ({ path: "/hostel-rooms", body }),
    HostelRoomSchema,
    (scope) => queryKeys.m53.rooms(scope, null).slice(0, -1),
  );
}

export function useUpdateRoom() {
  return useOnlineWrite(
    "PATCH",
    ({ roomId, input }: { roomId: string; input: HostelRoomInput }) => ({
      path: `/hostel-rooms/${encodeURIComponent(roomId)}`,
      body: input,
    }),
    HostelRoomSchema,
    (scope) => queryKeys.m53.rooms(scope, null).slice(0, -1),
  );
}

export function useAllocateBed() {
  return useOnlineWrite(
    "POST",
    (body: BedAllocationInput) => ({ path: "/bed-allocations", body }),
    BedAllocationSchema,
    (scope) => queryKeys.m53.bedAllocations(scope, null).slice(0, -1),
  );
}

export function useEndAllocation() {
  return useOnlineWrite(
    "POST",
    ({ allocationId, input }: { allocationId: string; input: BedAllocationEndInput }) => ({
      path: `/bed-allocations/${encodeURIComponent(allocationId)}/end`,
      body: input,
    }),
    BedAllocationSchema,
    (scope) => queryKeys.m53.bedAllocations(scope, null).slice(0, -1),
  );
}

export function useAddMessSubscription() {
  return useOnlineWrite(
    "POST",
    (body: MessSubscriptionInput) => ({ path: "/mess-subscriptions", body }),
    MessSubscriptionSchema,
    (scope) => queryKeys.m53.messSubscriptions(scope, null).slice(0, -1),
  );
}

export function useUpdateMessSubscription() {
  return useOnlineWrite(
    "PATCH",
    ({ subscriptionId, input }: { subscriptionId: string; input: MessSubscriptionInput }) => ({
      path: `/mess-subscriptions/${encodeURIComponent(subscriptionId)}`,
      body: input,
    }),
    MessSubscriptionSchema,
    (scope) => queryKeys.m53.messSubscriptions(scope, null).slice(0, -1),
  );
}

export function useRequestOutPass() {
  return useOnlineWrite(
    "POST",
    (body: OutPassRequestInput) => ({ path: "/out-passes", body }),
    OutPassSchema,
    (scope) => queryKeys.m53.outPasses(scope, null).slice(0, -1),
  );
}

export function useGuardianApproveOutPass() {
  return useOnlineWrite(
    "POST",
    ({ passId }: { passId: string }) => ({
      path: `/out-passes/${encodeURIComponent(passId)}/guardian-approve`,
    }),
    OutPassSchema,
    (scope) => queryKeys.m53.outPasses(scope, null).slice(0, -1),
  );
}

export function useDecideOutPass() {
  return useOnlineWrite(
    "POST",
    ({ passId, input }: { passId: string; input: OutPassDecisionInput }) => ({
      path: `/out-passes/${encodeURIComponent(passId)}/decide`,
      body: input,
    }),
    OutPassSchema,
    (scope) => queryKeys.m53.outPasses(scope, null).slice(0, -1),
  );
}

export function useDecideAllocationSuggestion() {
  return useOnlineWrite(
    "POST",
    ({
      suggestionId,
      input,
    }: {
      suggestionId: string;
      input: AllocationSuggestionDecisionInput;
    }) => ({
      path: `/allocation-suggestions/${encodeURIComponent(suggestionId)}/decide`,
      body: input,
    }),
    AllocationSuggestionSchema,
    (scope) => queryKeys.m53.allocationSuggestions(scope, null).slice(0, -1),
  );
}

export function useStartRollCall() {
  const { scope } = useServices();
  const qc = useQueryClient();
  return useOutboxMutation<RollCallInput, RollCall>({
    moduleId: "M53",
    operation: "rollcall.start",
    mergeRule: "append-only",
    priority: "high",
    send: async (client, body, key) => {
      const result = await client.send("POST", "/roll-calls", body, RollCallSchema, {
        headers: idempotencyHeaders(key),
      });
      if (scope)
        await qc.invalidateQueries({ queryKey: queryKeys.m53.rollCalls(scope, null).slice(0, -1) });
      return result;
    },
  });
}

export function useRecordRollCallMark() {
  const { scope } = useServices();
  const qc = useQueryClient();
  return useOutboxMutation<RollCallMarkInput, RollCallMark>({
    moduleId: "M53",
    operation: "rollcall.mark",
    mergeRule: "append-only",
    priority: "high",
    send: async (client, body, key) => {
      const result = await client.send("POST", "/roll-call-marks", body, RollCallMarkSchema, {
        headers: idempotencyHeaders(key),
      });
      if (scope)
        await qc.invalidateQueries({
          queryKey: queryKeys.m53.rollCallMarks(scope, body.rollCallId),
        });
      return result;
    },
  });
}
