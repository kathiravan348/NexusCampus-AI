import {
  ExtensionFrameSchema,
  InstalledExtensionSchema,
  PAGE_SIZE_MAX,
  pageSchema,
} from "@nexus/contracts";
import { useMutation } from "@tanstack/react-query";
import { useCallback } from "react";
import type { QueryParams } from "../client";
import { queryKeys } from "../keys";
import { NO_PERSIST, useScopedQuery, useServices } from "../query";

/** M76 opening an extension (NEX-695, D295): online only, nothing is kept on the device. */
const InstalledPage = pageSchema(InstalledExtensionSchema);
const anything = { parse: (value: unknown) => value };

export function useInstalledExtensions(enabled: boolean) {
  return useScopedQuery(
    (s) => queryKeys.m76.installs(s, "open"),
    (c, signal) =>
      c.get("/installed-extensions", InstalledPage, { pageSize: PAGE_SIZE_MAX }, { signal }),
    enabled,
    NO_PERSIST,
  );
}

/** Asks for the frame's address once, when a person opens it: a refetch would start the extension again. */
export function useOpenExtension() {
  const { client } = useServices();
  return useMutation({
    mutationFn: (installId: string) =>
      client.get(
        `/extension-installs/${encodeURIComponent(installId)}/frame`,
        ExtensionFrameSchema,
      ),
  });
}

/** Reads for an extension. The header narrows the person's rights to what was approved; the server decides. */
export function useReadForExtension(installId: string) {
  const { client } = useServices();
  return useCallback(
    (path: string, query: QueryParams, signal: AbortSignal) =>
      client.get(path, anything, query, { signal, headers: { "X-Nexus-Extension": installId } }),
    [client, installId],
  );
}
