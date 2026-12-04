import {
  FileLinkSchema,
  LearnerMediaConsentSchema,
  MediaItemSchema,
  MediaUploadSchema,
  PAGE_SIZE_MAX,
  PortfolioEntrySchema,
  PortfolioExportSchema,
  PortfolioSchema,
  pageSchema,
  type MediaConsentAnswer,
  type MediaKind,
  type MediaUploadRequest,
  type MediaVisibility,
  type PortfolioExportRequest,
} from "@nexus/contracts";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { queryKeys } from "../keys";
import { idempotencyHeaders } from "../mutation";
import { useScopedQuery, useServices } from "../query";
import { postToSignedUpload, readBlobBytes, sha256Hex, stripImageMetadata } from "../upload";

const all = { pageSize: PAGE_SIZE_MAX };
const MediaItemPage = pageSchema(MediaItemSchema);
const LearnerMediaConsentPage = pageSchema(LearnerMediaConsentSchema);
const PortfolioPage = pageSchema(PortfolioSchema);
const PortfolioEntryPage = pageSchema(PortfolioEntrySchema);
const PortfolioExportPage = pageSchema(PortfolioExportSchema);

export function useMediaItems() {
  return useScopedQuery(
    (s) => queryKeys.m91.mediaItems(s),
    (c, signal) => c.get("/media-items", MediaItemPage, all, { signal }),
  );
}

export function useLearnerMediaConsents(learnerId: string | null = null) {
  const query = learnerId === null ? all : { ...all, learnerId };
  return useScopedQuery(
    (s) => queryKeys.m91.learnerMediaConsents(s, learnerId),
    (c, signal) => c.get("/learner-media-consents", LearnerMediaConsentPage, query, { signal }),
  );
}

export function usePortfolios(learnerId: string | null = null) {
  const query = learnerId === null ? all : { ...all, learnerId };
  return useScopedQuery(
    (s) => queryKeys.m91.portfolios(s, learnerId),
    (c, signal) => c.get("/portfolios", PortfolioPage, query, { signal }),
  );
}

export function usePortfolio(portfolioId: string | null) {
  const path = `/portfolios/${encodeURIComponent(portfolioId ?? "")}`;
  return useScopedQuery(
    (s) => queryKeys.m91.portfolio(s, portfolioId),
    (c, signal) => c.get(path, PortfolioSchema, undefined, { signal }),
    portfolioId !== null,
  );
}

export function usePortfolioEntries(portfolioId: string | null) {
  const path = `/portfolios/${encodeURIComponent(portfolioId ?? "")}/entries`;
  return useScopedQuery(
    (s) => queryKeys.m91.portfolioEntries(s, portfolioId),
    (c, signal) => c.get(path, PortfolioEntryPage, all, { signal }),
    portfolioId !== null,
  );
}

export function usePortfolioExports(portfolioId: string | null) {
  const path = `/portfolios/${encodeURIComponent(portfolioId ?? "")}/exports`;
  return useScopedQuery(
    (s) => queryKeys.m91.portfolioExports(s, portfolioId),
    (c, signal) => c.get(path, PortfolioExportPage, all, { signal }),
    portfolioId !== null,
  );
}

function requireOnline() {
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    throw new Error("Connect to save");
  }
}

export function useAnswerMediaConsent(learnerId: string) {
  const { client, scope } = useServices();
  const qc = useQueryClient();
  return useMutation({
    networkMode: "always",
    retry: false,
    mutationFn: async (input: MediaConsentAnswer) => {
      if (!scope) throw new Error("Sign in before writing");
      requireOnline();
      const consent = await client.send(
        "PUT",
        `/learners/${encodeURIComponent(learnerId)}/media-consent`,
        input,
        LearnerMediaConsentSchema,
        { headers: idempotencyHeaders(globalThis.crypto.randomUUID()) },
      );
      await Promise.all([
        qc.invalidateQueries({ queryKey: queryKeys.m91.learnerMediaConsents(scope, learnerId) }),
        qc.invalidateQueries({ queryKey: queryKeys.m91.learnerMediaConsents(scope, null) }),
      ]);
      return consent;
    },
  });
}

export interface UploadMediaItemInput {
  readonly file: Blob;
  readonly kind: MediaKind;
  readonly fileName: string;
  readonly contentType?: string;
  readonly capturedAt: string;
  readonly taggedLearnerIds: readonly string[];
  readonly visibility: MediaVisibility;
  readonly caption: string | null;
  readonly outcomeIds: readonly string[];
}

/**
 * Two-step online-only media upload (D126, D127): strips photo metadata in the browser before hashing,
 * initiates `POST /media-items/uploads`, posts the bytes directly to storage, completes, and refreshes media items.
 * Never queues files in the offline outbox.
 */
export function useUploadMediaItem() {
  const { client, scope } = useServices();
  const qc = useQueryClient();
  return useMutation({
    networkMode: "always",
    retry: false,
    mutationFn: async (input: UploadMediaItemInput) => {
      if (!scope) throw new Error("Sign in before writing");
      requireOnline();
      const contentType = input.contentType ?? input.file.type;
      const rawBytes = await readBlobBytes(input.file);
      const bytes = input.kind === "photo" ? stripImageMetadata(rawBytes, contentType) : rawBytes;
      const sha256 = await sha256Hex(bytes);
      const body: MediaUploadRequest = {
        kind: input.kind,
        fileName: input.fileName,
        contentType,
        sizeBytes: bytes.byteLength,
        sha256,
        capturedAt: input.capturedAt,
        taggedLearnerIds: [...input.taggedLearnerIds],
        visibility: input.visibility,
        caption: input.caption,
        outcomeIds: [...input.outcomeIds],
      };
      const initiated = await client.send("POST", "/media-items/uploads", body, MediaUploadSchema, {
        headers: idempotencyHeaders(globalThis.crypto.randomUUID()),
      });
      const copy = new Uint8Array(bytes.byteLength);
      copy.set(bytes);
      await postToSignedUpload(initiated.upload, new Blob([copy], { type: contentType }));
      const item = await client.send(
        "POST",
        `/media-items/${encodeURIComponent(initiated.mediaItemId)}/complete`,
        undefined,
        MediaItemSchema,
        { headers: idempotencyHeaders(globalThis.crypto.randomUUID()) },
      );
      await qc.invalidateQueries({ queryKey: queryKeys.m91.mediaItems(scope) });
      return item;
    },
  });
}

/** Requests a short-lived signed download link; never cached, stored or logged (D126). */
export function useMediaFileLink() {
  const { client, scope } = useServices();
  return useMutation({
    networkMode: "always",
    retry: false,
    gcTime: 0,
    mutationFn: async (mediaItemId: string) => {
      if (!scope) throw new Error("Sign in before reading");
      return client.get(`/media-items/${encodeURIComponent(mediaItemId)}/file`, FileLinkSchema);
    },
  });
}

/**
 * Online-only portfolio export request (D127, D129): never queues in the offline outbox,
 * sends an `Idempotency-Key`, and refreshes that portfolio's exports list.
 */
export function useRequestPortfolioExport(portfolioId: string) {
  const { client, scope } = useServices();
  const qc = useQueryClient();
  return useMutation({
    networkMode: "always",
    retry: false,
    mutationFn: async (input: PortfolioExportRequest) => {
      if (!scope) throw new Error("Sign in before writing");
      requireOnline();
      const record = await client.send(
        "POST",
        `/portfolios/${encodeURIComponent(portfolioId)}/exports`,
        input,
        PortfolioExportSchema,
        { headers: idempotencyHeaders(globalThis.crypto.randomUUID()) },
      );
      await qc.invalidateQueries({ queryKey: queryKeys.m91.portfolioExports(scope, portfolioId) });
      return record;
    },
  });
}

/** Requests a short-lived signed download link for a ready portfolio export; never cached, stored or logged (D126). */
export function usePortfolioExportFileLink() {
  const { client, scope } = useServices();
  return useMutation({
    networkMode: "always",
    retry: false,
    gcTime: 0,
    mutationFn: async (exportId: string) => {
      if (!scope) throw new Error("Sign in before reading");
      return client.get(`/portfolio-exports/${encodeURIComponent(exportId)}/file`, FileLinkSchema);
    },
  });
}
