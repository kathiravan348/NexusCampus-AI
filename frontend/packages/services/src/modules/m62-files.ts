import {
  FileLinkSchema,
  WellbeingFileSchema,
  WellbeingFileUploadRequestSchema,
  WellbeingFileUploadSchema,
} from "@nexus/contracts";
import { useMutation } from "@tanstack/react-query";
import { idempotencyHeaders } from "../mutation";
import { useServices } from "../query";
import { postToSignedUpload, readBlobBytes, sha256Hex, stripImageMetadata } from "../upload";

/** D126 / D127 / D225: online-only M62 PIA file upload, with image metadata stripped before hashing. */
export function useUploadWellbeingFile() {
  const { client, scope } = useServices();
  return useMutation({
    networkMode: "always",
    retry: false,
    gcTime: 0,
    mutationFn: async (file: Blob) => {
      if (!scope) throw new Error("Sign in before writing");
      if (typeof navigator !== "undefined" && navigator.onLine === false)
        throw new Error("Connect to save");
      const raw = await readBlobBytes(file);
      const contentType = file.type;
      const bytes =
        contentType === "image/jpeg" || contentType === "image/png"
          ? stripImageMetadata(raw, contentType)
          : raw;
      const body = WellbeingFileUploadRequestSchema.parse({
        purpose: "pia",
        contentType,
        sizeBytes: bytes.byteLength,
        sha256: await sha256Hex(bytes),
      });
      const initiated = await client.send(
        "POST",
        "/wellbeing-files/uploads",
        body,
        WellbeingFileUploadSchema,
        { headers: idempotencyHeaders(crypto.randomUUID()) },
      );
      await postToSignedUpload(
        initiated.upload,
        new Blob([new Uint8Array(bytes)], { type: contentType }),
      );
      return client.send(
        "POST",
        `/wellbeing-files/${encodeURIComponent(initiated.fileId)}/complete`,
        undefined,
        WellbeingFileSchema,
      );
    },
  });
}

/** D126 / D225: signed download links for M62 PIA files are transient mutations. */
export function useWellbeingFileLink() {
  const { client, scope } = useServices();
  return useMutation({
    networkMode: "always",
    retry: false,
    gcTime: 0,
    mutationFn: async (fileId: string) => {
      if (!scope) throw new Error("Sign in before reading");
      return client.get(`/wellbeing-files/${encodeURIComponent(fileId)}/file`, FileLinkSchema);
    },
  });
}
