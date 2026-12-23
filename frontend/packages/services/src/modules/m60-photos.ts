import {
  FileLinkSchema,
  VisitorBadgeSchema,
  VisitorPassSchema,
  VisitorPhotoUploadRequestSchema,
  VisitorPhotoUploadSchema,
  type VisitorPass,
} from "@nexus/contracts";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { ApiClient } from "../client";
import { queryKeys } from "../keys";
import { idempotencyHeaders } from "../mutation";
import { useServices } from "../query";
import { postToSignedUpload, readBlobBytes, sha256Hex, stripImageMetadata } from "../upload";

/** D126 / D127 / D280: visitor photos and badges are online only and are never cached or stored on the device. */

const passPath = (passId: string, rest: string) =>
  `/visitor-passes/${encodeURIComponent(passId)}/${rest}`;

function usePhotoWrite<T>(send: (client: ApiClient, vars: T) => Promise<VisitorPass>) {
  const { client, scope } = useServices();
  const qc = useQueryClient();
  return useMutation({
    networkMode: "always",
    retry: false,
    gcTime: 0,
    mutationFn: async (vars: T) => {
      if (!scope) throw new Error("Sign in before writing");
      if (typeof navigator !== "undefined" && navigator.onLine === false)
        throw new Error("Connect to save");
      const pass = await send(client, vars);
      const prefix = queryKeys.m60.visitorPasses(scope, null).slice(0, -2);
      await qc.invalidateQueries({ queryKey: prefix });
      return pass;
    },
  });
}

const write = () => ({ headers: idempotencyHeaders(crypto.randomUUID()) });

/** Strips the metadata of the picture (such as its location), uploads it and lets the server check it. */
export function useSetVisitorPhoto() {
  return usePhotoWrite(async (client, { passId, file }: { passId: string; file: Blob }) => {
    const bytes = stripImageMetadata(await readBlobBytes(file), file.type);
    const body = VisitorPhotoUploadRequestSchema.parse({
      contentType: file.type,
      sizeBytes: bytes.byteLength,
      sha256: await sha256Hex(bytes),
    });
    const uploads = passPath(passId, "photos/uploads");
    const started = await client.send("POST", uploads, body, VisitorPhotoUploadSchema, write());
    await postToSignedUpload(
      started.upload,
      new Blob([new Uint8Array(bytes)], { type: file.type }),
    );
    const complete = passPath(passId, `photos/${encodeURIComponent(started.fileId)}/complete`);
    return client.send("POST", complete, undefined, VisitorPassSchema, write());
  });
}

export function useRemoveVisitorPhoto() {
  return usePhotoWrite((client, { passId }: { passId: string }) =>
    client.send("POST", passPath(passId, "photo/remove"), undefined, VisitorPassSchema, write()),
  );
}

/** A signed link that lives a few minutes; each call is an audited read, so nothing asks for it by itself. */
export function useVisitorPhotoLink() {
  const { client, scope } = useServices();
  return useMutation({
    networkMode: "always",
    retry: false,
    gcTime: 0,
    mutationFn: async (passId: string) => {
      if (!scope) throw new Error("Sign in before reading");
      return client.get(passPath(passId, "photo"), FileLinkSchema);
    },
  });
}

/** What the printed badge shows, with the photo's link when there is one. */
export function useVisitorBadge() {
  const { client, scope } = useServices();
  return useMutation({
    networkMode: "always",
    retry: false,
    gcTime: 0,
    mutationFn: async ({ passId, photo }: { passId: string; photo: boolean }) => {
      if (!scope) throw new Error("Sign in before reading");
      const [badge, link] = await Promise.all([
        client.get(passPath(passId, "badge"), VisitorBadgeSchema),
        photo ? client.get(passPath(passId, "photo"), FileLinkSchema) : null,
      ]);
      return { badge, photoUrl: link?.url ?? null };
    },
  });
}
