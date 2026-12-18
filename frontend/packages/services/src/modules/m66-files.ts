import {
  FileLinkSchema,
  TripConsentFileSchema,
  TripConsentFileUploadRequestSchema,
  TripConsentFileUploadSchema,
} from "@nexus/contracts";
import { useMutation } from "@tanstack/react-query";
import { idempotencyHeaders } from "../mutation";
import { useServices } from "../query";
import { postToSignedUpload, readBlobBytes, sha256Hex, stripImageMetadata } from "../upload";

/** D126 / D127: online-only trip consent files, with image metadata stripped before hashing. */
export interface UploadTripConsentFileInput {
  readonly file: Blob;
  readonly learnerId: string;
  readonly tripId: string;
}

export function useUploadTripConsentFile() {
  const { client, scope } = useServices();
  return useMutation({
    networkMode: "always",
    retry: false,
    gcTime: 0,
    mutationFn: async ({ file, learnerId, tripId }: UploadTripConsentFileInput) => {
      if (!scope) throw new Error("Sign in before writing");
      if (typeof navigator !== "undefined" && navigator.onLine === false)
        throw new Error("Connect to save");
      const raw = await readBlobBytes(file);
      const contentType = file.type;
      const bytes =
        contentType === "image/jpeg" || contentType === "image/png"
          ? stripImageMetadata(raw, contentType)
          : raw;
      const body = TripConsentFileUploadRequestSchema.parse({
        learnerId,
        tripId,
        contentType,
        sizeBytes: bytes.byteLength,
        sha256: await sha256Hex(bytes),
      });
      const initiated = await client.send(
        "POST",
        "/trip-consent-files/uploads",
        body,
        TripConsentFileUploadSchema,
        { headers: idempotencyHeaders(crypto.randomUUID()) },
      );
      await postToSignedUpload(
        initiated.upload,
        new Blob([new Uint8Array(bytes)], { type: contentType }),
      );
      return client.send(
        "POST",
        `/trip-consent-files/${encodeURIComponent(initiated.fileId)}/complete`,
        undefined,
        TripConsentFileSchema,
      );
    },
  });
}

/** D126: signed download links are transient mutations. */
export function useTripConsentFileLink() {
  const { client, scope } = useServices();
  return useMutation({
    networkMode: "always",
    retry: false,
    gcTime: 0,
    mutationFn: async (fileId: string) => {
      if (!scope) throw new Error("Sign in before reading");
      return client.get(`/trip-consent-files/${encodeURIComponent(fileId)}/file`, FileLinkSchema);
    },
  });
}
