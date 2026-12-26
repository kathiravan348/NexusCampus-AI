import {
  LiveBusSchema,
  pageSchema,
  PAGE_SIZE_MAX,
  VehiclePositionSchema,
  type VehiclePosition,
} from "@nexus/contracts";
import { useQuery } from "@tanstack/react-query";
import { queryKeys } from "../keys";
import { NO_PERSIST, useScopedQuery, useServices } from "../query";

const LiveBusPage = pageSchema(LiveBusSchema);
const PositionPage = pageSchema(VehiclePositionSchema);

/** Running buses the person may see, read again every 15 seconds. Never kept on the device. */
export function useBusMap(online: boolean) {
  const { client, scope } = useServices();
  return useQuery({
    queryKey: scope ? queryKeys.m52.map(scope) : ["signed-out"],
    queryFn: ({ signal }) =>
      client.get("/bus-map", LiveBusPage, { pageSize: PAGE_SIZE_MAX }, { signal }),
    enabled: online && !!scope,
    meta: NO_PERSIST,
    staleTime: 0,
    gcTime: 0,
    refetchInterval: 15_000,
  });
}

/** Every recorded position of one trip in time order, for the replay. */
export function useTripPath(tripId: string) {
  return useScopedQuery(
    (s) => queryKeys.m52.path(s, tripId),
    async (c, signal) => {
      const rows: VehiclePosition[] = [];
      for (let page = 1; ; page += 1) {
        const part = await c.get(
          `/transport-trips/${encodeURIComponent(tripId)}/positions`,
          PositionPage,
          { page, pageSize: PAGE_SIZE_MAX },
          { signal },
        );
        rows.push(...part.items);
        if (part.items.length === 0 || rows.length >= part.total) return rows;
      }
    },
    true,
    NO_PERSIST,
  );
}
