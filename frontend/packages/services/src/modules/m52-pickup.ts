import {
  BusPickupSchema,
  pageSchema,
  type BusPickupInput,
  type PickupDesk,
} from "@nexus/contracts";
import { useQuery } from "@tanstack/react-query";
import { queryKeys } from "../keys";
import { NO_PERSIST, useServices } from "../query";
import { useOnlineWrite } from "./m52-writes";
const pickups = pageSchema(BusPickupSchema);
export function useBusPickups(desk: PickupDesk, online: boolean, page: number) {
  const { client, scope } = useServices();
  return useQuery({
    queryKey: scope ? [...queryKeys.m52.pickups(scope), desk, page] : ["signed-out"],
    queryFn: ({ signal }) =>
      client.get("/bus-pickups/" + desk, pickups, { page, pageSize: 25 }, { signal }),
    enabled: online && !!scope,
    meta: NO_PERSIST,
    staleTime: 0,
    gcTime: 0,
    refetchInterval: 15000,
  });
}
export function useChangePickup(desk: PickupDesk) {
  return useOnlineWrite(
    "POST",
    (body: BusPickupInput) => ({ path: "/bus-pickups/" + desk, body }),
    BusPickupSchema,
    queryKeys.m52.pickups,
  );
}
