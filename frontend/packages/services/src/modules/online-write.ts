import { useMutation, useQueryClient, type QueryKey } from "@tanstack/react-query";
import type { Parser } from "../client";
import type { KeyScope } from "../keys";
import { idempotencyHeaders } from "../mutation";
import { NO_PERSIST, useServices } from "../query";

/**
 * A write that needs a connection (NEX-763): never queued, never repeated by itself, sent once with its own key.
 * After it, the lists in `refresh` are read again. The answer is never saved on the device and forgotten once unused.
 */
export function useOnlineWrite<T, R>(
  method: "POST" | "PUT" | "PATCH" | "DELETE",
  request: (vars: T) => { readonly path: string; readonly body?: unknown },
  schema: Parser<R>,
  refresh: readonly ((scope: KeyScope) => QueryKey)[],
) {
  const { client, scope } = useServices();
  const cache = useQueryClient();
  return useMutation({
    networkMode: "always",
    retry: false,
    gcTime: 0,
    meta: NO_PERSIST,
    mutationFn: async (vars: T) => {
      if (!scope) throw new Error("Sign in before writing");
      if (typeof navigator !== "undefined" && navigator.onLine === false) {
        throw new Error("Connect to save");
      }
      const { path, body } = request(vars);
      const result = await client.send(method, path, body, schema, {
        headers: idempotencyHeaders(globalThis.crypto.randomUUID()),
      });
      await Promise.all(refresh.map((key) => cache.invalidateQueries({ queryKey: key(scope) })));
      return result;
    },
  });
}
