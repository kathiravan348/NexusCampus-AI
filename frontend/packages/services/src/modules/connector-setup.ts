import { ConnectorStatusSchema, type ConnectorCommand } from "@nexus/contracts";
import { useQuery } from "@tanstack/react-query";
import { queryKeys } from "../keys";
import { NO_PERSIST, useServices } from "../query";
import { useOnlineWrite } from "./online-write";
export function useConnectorSetup(id: string, enabled: boolean) {
  const { scope, client } = useServices();
  const base = "/integration-connections/" + encodeURIComponent(id) + "/";
  const status = useQuery({
    queryKey: scope ? queryKeys.m75.setup(scope, id) : ["signed-out"],
    enabled: !!scope && enabled,
    queryFn: ({ signal }) =>
      client.get(base + "setup", ConnectorStatusSchema, undefined, { signal }),
    meta: NO_PERSIST,
    refetchInterval: 60000,
    gcTime: 0,
  });
  const save = useOnlineWrite(
    "POST",
    ({ action, body }: ConnectorCommand) => ({ path: base + action, body }),
    ConnectorStatusSchema,
    [
      (s) => queryKeys.m75.setup(s, id),
      (s) => queryKeys.m75.connections(s, null).slice(0, -1),
      (s) => queryKeys.m75.syncJobs(s, null).slice(0, -1),
    ],
  );
  return { status, save };
}
