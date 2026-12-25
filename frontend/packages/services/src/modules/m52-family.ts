import { BusMessageSchema, pageSchema } from "@nexus/contracts";
import { useQuery } from "@tanstack/react-query";
import { queryKeys } from "../keys";
import { NO_PERSIST, useServices } from "../query";
const messages = pageSchema(BusMessageSchema);
export function useBusMessages(online: boolean, page: number) {
  const { client, scope } = useServices();
  return useQuery({
    queryKey: scope ? queryKeys.m52.messages(scope, page) : ["signed-out"],
    queryFn: ({ signal }) =>
      client.get("/bus-messages", messages, { page, pageSize: 20 }, { signal }),
    enabled: online && !!scope,
    meta: NO_PERSIST,
    staleTime: 0,
    gcTime: 0,
    refetchInterval: 15000,
  });
}
