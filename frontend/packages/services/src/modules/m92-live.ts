import {
  CameraAccessSchema,
  CameraConnectSchema,
  CameraViewingEntrySchema,
  CameraViewingSchema,
  PAGE_SIZE_MAX,
  pageSchema,
  type CameraConnectInput,
  type CameraViewingInput,
} from "@nexus/contracts";
import { useQuery } from "@tanstack/react-query";
import { queryKeys, type KeyScope } from "../keys";
import { NO_PERSIST, useServices } from "../query";
import { useOnlineWrite } from "./online-write";

/** M92 live view (NEX-869, D350): online only, nothing is kept on the device. */
const access = (s: KeyScope) => queryKeys.m92.access(s);
const viewings = (s: KeyScope) => queryKeys.m92.viewings(s);
const at = (id: string, step: string) => `/camera-viewings/${encodeURIComponent(id)}/${step}`;

/** The cameras that I was chosen for. Asked again each minute, because the hours begin and end. */
export function useCameraAccess(enabled = true) {
  const { client, scope } = useServices();
  return useQuery({
    queryKey: scope ? access(scope) : ["signed-out"],
    queryFn: ({ signal }) =>
      client.get("/camera-access", CameraAccessSchema, undefined, { signal }),
    enabled: scope !== null && enabled,
    refetchInterval: 60_000,
    meta: NO_PERSIST,
  });
}

/** Who watched which camera, the newest first. */
export function useCameraViewings() {
  const { client, scope } = useServices();
  return useQuery({
    queryKey: scope ? viewings(scope) : ["signed-out"],
    queryFn: ({ signal }) =>
      client.get(
        "/camera-viewings",
        pageSchema(CameraViewingEntrySchema),
        { pageSize: PAGE_SIZE_MAX },
        { signal },
      ),
    enabled: scope !== null,
    refetchInterval: 15_000,
    meta: NO_PERSIST,
  });
}

/** Opens the entry in the log; the picture comes after it. */
export const useStartViewing = () =>
  useOnlineWrite(
    "POST",
    (body: CameraViewingInput) => ({ path: "/camera-viewings", body }),
    CameraViewingSchema,
    [],
  );

export const useConnectViewing = () =>
  useOnlineWrite(
    "POST",
    ({ id, offer }: CameraConnectInput & { readonly id: string }) => ({
      path: at(id, "connect"),
      body: { offer },
    }),
    CameraConnectSchema,
    [],
  );

/** The page is still open; the answer says whether the view goes on. */
export const useViewingSeen = () =>
  useOnlineWrite(
    "POST",
    (id: string) => ({ path: at(id, "seen"), body: {} }),
    CameraViewingSchema,
    [],
  );

export const useCloseViewing = () =>
  useOnlineWrite(
    "POST",
    (id: string) => ({ path: at(id, "close"), body: {} }),
    CameraViewingSchema,
    [],
  );
