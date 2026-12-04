import {
  ContentAssetSchema,
  ContentAssetUploadSchema,
  ContentAttemptSchema,
  ContentItemSchema,
  FileLinkSchema,
  PAGE_SIZE_MAX,
  pageSchema,
  type ContentAssetKind,
  type ContentAssetUploadRequest,
  type ContentItem,
  type ContentLessonInput,
} from "@nexus/contracts";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ApiRequestError } from "../client";
import { queryKeys } from "../keys";
import { idempotencyHeaders, useOutboxMutation } from "../mutation";
import { useScopedQuery, useServices } from "../query";
import { useSession } from "../session";
import { postToSignedUpload, readBlobBytes, sha256Hex, stripImageMetadata } from "../upload";

const all = { pageSize: PAGE_SIZE_MAX };
const ContentItemPage = pageSchema(ContentItemSchema);
const ContentAssetPage = pageSchema(ContentAssetSchema);
const ContentAttemptPage = pageSchema(ContentAttemptSchema);

export function useContentItems() {
  return useScopedQuery(queryKeys.m31.contentItems, (c, signal) =>
    c.get("/content-items", ContentItemPage, all, { signal }),
  );
}

export function useContentItem(contentItemId: string | null) {
  return useScopedQuery(
    (s) => queryKeys.m31.contentItem(s, contentItemId),
    (c, signal) =>
      c.get(
        `/content-items/${encodeURIComponent(contentItemId ?? "")}`,
        ContentItemSchema,
        undefined,
        { signal },
      ),
    contentItemId !== null,
  );
}

export function useContentAssets() {
  return useScopedQuery(queryKeys.m31.contentAssets, (c, signal) =>
    c.get("/content-assets", ContentAssetPage, all, { signal }),
  );
}

export function useContentAttempts(contentItemId: string | null = null) {
  return useScopedQuery(
    (s) => queryKeys.m31.contentAttempts(s, contentItemId),
    (c, signal) =>
      c.get("/content-attempts", ContentAttemptPage, { ...all, contentItemId }, { signal }),
  );
}

function useInvalidateContent() {
  const { session } = useSession();
  const qc = useQueryClient();

  return async (contentItemId: string) => {
    if (!session) return;
    await Promise.all([
      qc.invalidateQueries({ queryKey: queryKeys.m31.contentItems(session) }),
      qc.invalidateQueries({ queryKey: queryKeys.m31.contentItem(session, contentItemId) }),
    ]);
  };
}

function useContentAction(action: "accessibility-check" | "publish") {
  const invalidate = useInvalidateContent();
  return useOutboxMutation<string, ContentItem>({
    moduleId: "M31",
    operation: `content.${action}`,
    mergeRule: "lww-audited",
    send: async (client, contentItemId, key) => {
      try {
        const item = await client.send(
          "POST",
          `/content-items/${encodeURIComponent(contentItemId)}/${action}`,
          undefined,
          ContentItemSchema,
          { headers: idempotencyHeaders(key) },
        );
        await invalidate(contentItemId);
        return item;
      } catch (error) {
        if (action === "publish" && error instanceof ApiRequestError && error.status === 409) {
          await invalidate(contentItemId);
        }
        throw error;
      }
    },
  });
}

/** Runs `POST /content-items/:id/accessibility-check` (M31, L2 outbox write). */
export function useCheckContentAccessibility() {
  return useContentAction("accessibility-check");
}

/** Publishes a clean draft or in-review item via `POST /content-items/:id/publish` (M31, L2). */
export function usePublishContentItem() {
  return useContentAction("publish");
}

export function useCreateContentLesson() {
  const invalidate = useInvalidateContent();
  return useOutboxMutation<ContentLessonInput, ContentItem>({
    moduleId: "M31",
    operation: "content.create",
    mergeRule: "lww-audited",
    send: async (client, input, key) => {
      const item = await client.send("POST", "/content-items", input, ContentItemSchema, {
        headers: idempotencyHeaders(key),
      });
      await invalidate(item.id);
      return item;
    },
  });
}

export function useUpdateContentLesson() {
  const invalidate = useInvalidateContent();
  return useOutboxMutation<{ id: string; input: ContentLessonInput }, ContentItem>({
    moduleId: "M31",
    operation: "content.update",
    mergeRule: "lww-audited",
    send: async (client, { id, input }, key) => {
      const item = await client.send(
        "PUT",
        `/content-items/${encodeURIComponent(id)}`,
        input,
        ContentItemSchema,
        {
          headers: idempotencyHeaders(key),
        },
      );
      await invalidate(item.id);
      return item;
    },
  });
}

const STRIPPED_IMAGE_TYPES: ReadonlySet<string> = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
]);

function requireOnline() {
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    throw new Error("Connect to save");
  }
}

export interface UploadContentAssetInput {
  readonly file: Blob;
  readonly kind: ContentAssetKind;
  readonly fileName: string;
  readonly contentType?: string;
}

/**
 * Two-step online-only content asset upload (D126, D127): strips JPEG/PNG/WebP metadata in the browser
 * before hashing (SVG, video, audio, PDF, ZIP and VTT stay untouched), initiates `POST /content-assets/uploads`,
 * posts bytes directly to storage, completes, and refreshes content assets. Never queues files in the outbox.
 */
export function useUploadContentAsset() {
  const { client, scope } = useServices();
  const qc = useQueryClient();
  return useMutation({
    networkMode: "always",
    retry: false,
    mutationFn: async (input: UploadContentAssetInput) => {
      if (!scope) throw new Error("Sign in before writing");
      requireOnline();
      const contentType = (input.contentType ?? input.file.type).trim();
      const rawBytes = await readBlobBytes(input.file);
      const bytes =
        input.kind === "image" && STRIPPED_IMAGE_TYPES.has(contentType)
          ? stripImageMetadata(rawBytes, contentType)
          : rawBytes;
      const sha256 = await sha256Hex(bytes);
      const body: ContentAssetUploadRequest = {
        kind: input.kind,
        fileName: input.fileName,
        contentType,
        sizeBytes: bytes.byteLength,
        sha256,
      };
      const initiated = await client.send(
        "POST",
        "/content-assets/uploads",
        body,
        ContentAssetUploadSchema,
        { headers: idempotencyHeaders(globalThis.crypto.randomUUID()) },
      );
      const copy = new Uint8Array(bytes.byteLength);
      copy.set(bytes);
      await postToSignedUpload(initiated.upload, new Blob([copy], { type: contentType }));
      const asset = await client.send(
        "POST",
        `/content-assets/${encodeURIComponent(initiated.contentAssetId)}/complete`,
        undefined,
        ContentAssetSchema,
        { headers: idempotencyHeaders(globalThis.crypto.randomUUID()) },
      );
      await qc.invalidateQueries({ queryKey: queryKeys.m31.contentAssets(scope) });
      return asset;
    },
  });
}

/** Requests a short-lived signed download link; never cached, stored or logged (D126). */
export function useContentAssetFileLink() {
  const { client, scope } = useServices();
  return useMutation({
    networkMode: "always",
    retry: false,
    gcTime: 0,
    mutationFn: async (contentAssetId: string) => {
      if (!scope) throw new Error("Sign in before reading");
      return client.get(
        `/content-assets/${encodeURIComponent(contentAssetId)}/file`,
        FileLinkSchema,
      );
    },
  });
}
