import {
  FileLinkSchema,
  CreditTransferSchema,
  type CreditTransferRequestInput,
  InternationalFileSchema,
  InternationalFileUploadRequestSchema,
  InternationalFileUploadSchema,
  type InternationalFilePurpose,
} from "@nexus/contracts";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { queryKeys } from "../keys";
import { idempotencyHeaders } from "../mutation";
import { useServices } from "../query";
import { postToSignedUpload, readBlobBytes, sha256Hex, stripImageMetadata } from "../upload";

/** D126 / D127 / D205: online-only international files, with image metadata stripped before hashing. */
export interface UploadInternationalFileInput {
  readonly file: Blob;
  readonly learnerId: string;
  readonly purpose: InternationalFilePurpose;
}

export function useUploadInternationalFile() {
  const { client, scope } = useServices();
  return useMutation({
    networkMode: "always",
    retry: false,
    gcTime: 0,
    mutationFn: async ({ file, learnerId, purpose }: UploadInternationalFileInput) => {
      if (!scope) throw new Error("Sign in before writing");
      if (typeof navigator !== "undefined" && navigator.onLine === false)
        throw new Error("Connect to save");
      const raw = await readBlobBytes(file);
      const contentType = file.type;
      const bytes =
        contentType === "image/jpeg" || contentType === "image/png"
          ? stripImageMetadata(raw, contentType)
          : raw;
      const body = InternationalFileUploadRequestSchema.parse({
        learnerId,
        purpose,
        contentType,
        sizeBytes: bytes.byteLength,
        sha256: await sha256Hex(bytes),
      });
      const initiated = await client.send(
        "POST",
        "/international-files/uploads",
        body,
        InternationalFileUploadSchema,
        { headers: idempotencyHeaders(crypto.randomUUID()) },
      );
      await postToSignedUpload(
        initiated.upload,
        new Blob([new Uint8Array(bytes)], { type: contentType }),
      );
      return client.send(
        "POST",
        `/international-files/${encodeURIComponent(initiated.fileId)}/complete`,
        undefined,
        InternationalFileSchema,
      );
    },
  });
}

/** D126: signed download links are transient mutations. */
export function useInternationalFileLink() {
  const { client, scope } = useServices();
  return useMutation({
    networkMode: "always",
    retry: false,
    gcTime: 0,
    mutationFn: async (fileId: string) => {
      if (!scope) throw new Error("Sign in before reading");
      return client.get(`/international-files/${encodeURIComponent(fileId)}/file`, FileLinkSchema);
    },
  });
}

export function useRequestCreditTransfer() {
  const { client, scope } = useServices();
  const qc = useQueryClient();
  return useMutation({
    networkMode: "always",
    retry: false,
    mutationFn: async (body: CreditTransferRequestInput) => {
      if (!scope) throw new Error("Sign in before writing");
      if (typeof navigator !== "undefined" && !navigator.onLine) throw new Error("Connect to save");
      const row = await client.send("POST", "/credit-transfers", body, CreditTransferSchema, {
        headers: idempotencyHeaders(crypto.randomUUID()),
      });
      await qc.invalidateQueries({
        queryKey: queryKeys.m69.creditTransfers(scope, null).slice(0, -1),
      });
      return row;
    },
  });
}
