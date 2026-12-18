import {
  FileLinkSchema,
  HealthFileSchema,
  HealthFileUploadRequestSchema,
  HealthFileUploadSchema,
  type HealthFilePurpose,
} from "@nexus/contracts";
import { useMutation } from "@tanstack/react-query";
import { idempotencyHeaders } from "../mutation";
import { useServices } from "../query";
import { postToSignedUpload, readBlobBytes, sha256Hex, stripImageMetadata } from "../upload";

/** D126 / D127: online-only health files, with image metadata stripped before hashing. */
export interface UploadHealthFileInput {
  readonly file: Blob;
  readonly learnerId: string;
  readonly purpose: HealthFilePurpose;
}

export function useUploadHealthFile() {
  const { client, scope } = useServices();
  return useMutation({
    networkMode: "always",
    retry: false,
    gcTime: 0,
    mutationFn: async ({ file, learnerId, purpose }: UploadHealthFileInput) => {
      if (!scope) throw new Error("Sign in before writing");
      if (typeof navigator !== "undefined" && navigator.onLine === false)
        throw new Error("Connect to save");
      const raw = await readBlobBytes(file);
      const contentType = file.type;
      const bytes =
        contentType === "image/jpeg" || contentType === "image/png"
          ? stripImageMetadata(raw, contentType)
          : raw;
      const body = HealthFileUploadRequestSchema.parse({
        learnerId,
        purpose,
        contentType,
        sizeBytes: bytes.byteLength,
        sha256: await sha256Hex(bytes),
      });
      const initiated = await client.send(
        "POST",
        "/health-files/uploads",
        body,
        HealthFileUploadSchema,
        { headers: idempotencyHeaders(crypto.randomUUID()) },
      );
      await postToSignedUpload(
        initiated.upload,
        new Blob([new Uint8Array(bytes)], { type: contentType }),
      );
      return client.send(
        "POST",
        `/health-files/${encodeURIComponent(initiated.fileId)}/complete`,
        undefined,
        HealthFileSchema,
      );
    },
  });
}

/** D126: signed download links are transient mutations. */
export function useHealthFileLink() {
  const { client, scope } = useServices();
  return useMutation({
    networkMode: "always",
    retry: false,
    gcTime: 0,
    mutationFn: async (fileId: string) => {
      if (!scope) throw new Error("Sign in before reading");
      return client.get(`/health-files/${encodeURIComponent(fileId)}/file`, FileLinkSchema);
    },
  });
}
