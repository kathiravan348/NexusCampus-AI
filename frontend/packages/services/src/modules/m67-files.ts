import {
  FileLinkSchema,
  type PlacementFileKind,
  PlacementFileSchema,
  PlacementFileUploadRequestSchema,
  PlacementFileUploadSchema,
} from "@nexus/contracts";
import { useMutation } from "@tanstack/react-query";
import { idempotencyHeaders } from "../mutation";
import { useServices } from "../query";
import { postToSignedUpload, readBlobBytes, sha256Hex } from "../upload";

/** D126 / D127: online-only placement PDFs. Image metadata stripping applies only to image uploads. */
export interface UploadPlacementFileInput {
  readonly file: Blob;
  readonly kind: PlacementFileKind;
  readonly applicationId: string | null;
}

export function useUploadPlacementFile() {
  const { client, scope } = useServices();
  return useMutation({
    networkMode: "always",
    retry: false,
    gcTime: 0,
    mutationFn: async ({ file, kind, applicationId }: UploadPlacementFileInput) => {
      if (!scope) throw new Error("Sign in before writing");
      if (typeof navigator !== "undefined" && navigator.onLine === false)
        throw new Error("Connect to save");
      if (file.type !== "application/pdf") throw new Error("PDF required");
      const bytes = await readBlobBytes(file);
      const contentType = file.type;
      const body = PlacementFileUploadRequestSchema.parse({
        kind,
        applicationId,
        contentType,
        sizeBytes: bytes.byteLength,
        sha256: await sha256Hex(bytes),
      });
      const initiated = await client.send(
        "POST",
        "/placement-files/uploads",
        body,
        PlacementFileUploadSchema,
        { headers: idempotencyHeaders(crypto.randomUUID()) },
      );
      await postToSignedUpload(
        initiated.upload,
        new Blob([new Uint8Array(bytes)], { type: contentType }),
      );
      return client.send(
        "POST",
        `/placement-files/${encodeURIComponent(initiated.fileId)}/complete`,
        undefined,
        PlacementFileSchema,
      );
    },
  });
}

/** D126: signed download links are transient mutations. */
export function usePlacementFileLink() {
  const { client, scope } = useServices();
  return useMutation({
    networkMode: "always",
    retry: false,
    gcTime: 0,
    mutationFn: async (fileId: string) => {
      if (!scope) throw new Error("Sign in before reading");
      return client.get(`/placement-files/${encodeURIComponent(fileId)}/file`, FileLinkSchema);
    },
  });
}
