import {
  CrewReceipt,
  CrewAlert,
  pageSchema,
  type CrewInput,
  PAGE_SIZE_MAX,
} from "@nexus/contracts";
import { useQueryClient, useMutation } from "@tanstack/react-query";
import { queryKeys } from "../keys";
import { idempotencyHeaders, useOutboxMutation } from "../mutation";
import { useScopedQuery, useServices } from "../query";
const path = "/bus-crew-reports";
const page = pageSchema(CrewAlert);
export function useDispatchInbox() {
  return useScopedQuery(queryKeys.m52.reports, (c, signal) =>
    c.get(path, page, { pageSize: PAGE_SIZE_MAX }, { signal }),
  );
}
export function useChecklist() {
  return useOutboxMutation<CrewInput, { kind: string }>({
    moduleId: "M52",
    operation: "crew.check",
    priority: "high",
    mergeRule: "append-only",
    send: (client, body, key) =>
      client.send("POST", path, body, CrewReceipt, { headers: idempotencyHeaders(key) }),
  });
}
export function useDispatch() {
  const { client, scope } = useServices();
  const qc = useQueryClient();
  return useMutation({
    networkMode: "always",
    retry: false,
    mutationFn: async (input: CrewInput | string) => {
      if (!scope || !navigator.onLine) throw new Error("Offline");
      const ack = typeof input === "string";
      const result = await client.send(
        "POST",
        ack ? path + "/" + encodeURIComponent(input) + "/acknowledge" : path,
        ack ? {} : input,
        CrewReceipt,
        { headers: idempotencyHeaders(crypto.randomUUID()) },
      );
      await qc.invalidateQueries({ queryKey: queryKeys.m52.reports(scope) });
      return result;
    },
  });
}
