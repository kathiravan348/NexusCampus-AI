import {
  ContentAssetSchema,
  ContentAssetUploadRequestSchema,
  ContentAssetUploadSchema,
  FileLinkSchema,
  type ContentAsset,
  type ContentAssetUpload,
  type ContentAssetUploadRequest,
} from "@nexus/contracts";
import { HttpResponse, http } from "msw";
import {
  ApiFailure,
  apiError,
  entitled,
  failureResponse,
  ofTenant,
  readViewer,
  type Viewer,
} from "../context";
import { mockDb } from "../db";
import { applyScenario, readScenario } from "../scenarios";
import { assetIdsOf, contentItems } from "./m31";
import { API_BASE, found, get, ok } from "./route";

const M = { module: "M31", permission: "m31.content.read" } as const;
const MANAGE = "m31.content.manage";
const INVALID_UPLOAD_FIELD = "Invalid content asset upload field";
const STORAGE_ORIGIN = "https://storage.invalid";
const UPLOAD_TTL_MS = 15 * 60 * 1000;
const FETCH_TTL_MS = 5 * 60 * 1000;

interface StoredObject {
  readonly bytes: Uint8Array;
  readonly contentType: string;
}
interface PendingContentAsset {
  readonly id: string;
  readonly tenantId: string;
  readonly input: ContentAssetUploadRequest;
  readonly createdAt: string;
  readonly uploadKey: string;
}
interface ContentAssetFileState {
  readonly pending: Map<string, PendingContentAsset>;
  readonly objects: Map<string, StoredObject>;
  readonly assetKeys: Map<string, string>;
  readonly uploadReplays: Map<string, { bodyHash: string; response: ContentAssetUpload }>;
  readonly uploadForms: Map<string, { key: string; expiresAt: string }>;
  readonly fetchLinks: Map<
    string,
    { key: string; contentType: string; fileName: string; expiresAt: string }
  >;
}

const assetFileStates = new WeakMap<readonly ContentAsset[], ContentAssetFileState>();

function fileState(): ContentAssetFileState {
  let state = assetFileStates.get(mockDb.contentAssets);
  if (!state) {
    state = {
      pending: new Map(),
      objects: new Map(),
      assetKeys: new Map(),
      uploadReplays: new Map(),
      uploadForms: new Map(),
      fetchLinks: new Map(),
    };
    assetFileStates.set(mockDb.contentAssets, state);
  }
  return state;
}

function invalidFields(paths: string[]): Response {
  return apiError(
    422,
    "invalid_request",
    paths.map((path) => ({ path, message: INVALID_UPLOAD_FIELD })),
  );
}

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = await globalThis.crypto.subtle.digest("SHA-256", copy.buffer);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

async function runManage(
  request: Request,
  handle: (viewer: Viewer, state: ContentAssetFileState) => Promise<Response>,
): Promise<Response> {
  const early = await applyScenario(readScenario(request));
  if (early) return early;
  try {
    const viewer = readViewer(request);
    if (!entitled(viewer.tenantId, M.module)) throw new ApiFailure("module_disabled");
    if (!viewer.permissions.has(MANAGE)) throw new ApiFailure("forbidden");
    return await handle(viewer, fileState());
  } catch (error) {
    if (error instanceof ApiFailure) return failureResponse(error);
    throw error;
  }
}

function initiateAssetUpload(request: Request): Promise<Response> {
  return runManage(request, async (viewer, state) => {
    const key = request.headers.get("Idempotency-Key")?.trim();
    if (!key || key.length > 128 || /[^\x20-\x7e]/.test(key)) {
      throw new ApiFailure("invalid_request", [
        { path: "Idempotency-Key", message: "Idempotency-Key is required" },
      ]);
    }
    const rawText = await request.text();
    const bodyHash = await sha256Hex(new TextEncoder().encode(rawText));
    const replayKey = JSON.stringify([viewer.tenantId, viewer.userId, key]);
    const saved = state.uploadReplays.get(replayKey);
    if (saved) {
      if (saved.bodyHash !== bodyHash) throw new ApiFailure("conflict");
      return HttpResponse.json(saved.response, { status: 201 });
    }
    let raw: unknown;
    try {
      raw = rawText === "" ? null : (JSON.parse(rawText) as unknown);
    } catch {
      return invalidFields(["body"]);
    }
    const parsed = ContentAssetUploadRequestSchema.safeParse(raw);
    if (!parsed.success) {
      return invalidFields(
        parsed.error.issues.map((issue) =>
          issue.code === "unrecognized_keys" || issue.path.length === 0
            ? "body"
            : issue.path.join("."),
        ),
      );
    }
    const data = parsed.data;
    const contentAssetId = `cas-${globalThis.crypto.randomUUID()}`;
    const uploadKey = `t/${viewer.tenantId}/m31/obj_${globalThis.crypto.randomUUID()}`;
    const formToken = globalThis.crypto.randomUUID();
    const expiresAt = new Date(Date.now() + UPLOAD_TTL_MS).toISOString();
    state.pending.set(contentAssetId, {
      id: contentAssetId,
      tenantId: viewer.tenantId,
      input: data,
      createdAt: new Date().toISOString(),
      uploadKey,
    });
    state.uploadForms.set(formToken, { key: uploadKey, expiresAt });
    const response = ContentAssetUploadSchema.parse({
      contentAssetId,
      upload: {
        url: `${STORAGE_ORIGIN}/m31/uploads/${formToken}`,
        fields: {
          key: uploadKey,
          "Content-Type": data.contentType,
          policy: "mock-policy",
          "X-Amz-Signature": "mock-signature",
        },
        expiresAt,
      },
    });
    state.uploadReplays.set(replayKey, { bodyHash, response });
    return HttpResponse.json(response, { status: 201 });
  });
}

function completeAssetUpload(request: Request, assetId: string): Promise<Response> {
  return runManage(request, async (viewer, state) => {
    const stored = ofTenant(mockDb.contentAssets, viewer.tenantId).find(
      (row) => row.id === assetId,
    );
    if (stored) {
      if (!state.assetKeys.has(stored.id)) throw new ApiFailure("not_found");
      return HttpResponse.json(stored, { status: 200 });
    }
    const pending = state.pending.get(assetId);
    if (!pending || pending.tenantId !== viewer.tenantId) throw new ApiFailure("not_found");
    const uploaded = state.objects.get(pending.uploadKey);
    state.objects.delete(pending.uploadKey);
    if (
      !uploaded ||
      uploaded.bytes.byteLength !== pending.input.sizeBytes ||
      uploaded.contentType !== pending.input.contentType ||
      (await sha256Hex(uploaded.bytes)) !== pending.input.sha256
    ) {
      return invalidFields(["file"]);
    }
    // D128: promote verified bytes to a fresh private key so the upload form can never alter them.
    const finalKey = `t/${viewer.tenantId}/m31/obj_${globalThis.crypto.randomUUID()}`;
    state.objects.set(finalKey, uploaded);
    state.assetKeys.set(pending.id, finalKey);
    state.pending.delete(pending.id);
    const asset = ContentAssetSchema.parse({
      id: pending.id,
      tenantId: pending.tenantId,
      ...pending.input,
      createdAt: pending.createdAt,
    });
    mockDb.contentAssets.push(asset);
    return HttpResponse.json(asset, { status: 200 });
  });
}

export const m31AssetHandlers = [
  http.post(`*${API_BASE}/content-assets/uploads`, ({ request }) => initiateAssetUpload(request)),
  http.post(`*${API_BASE}/content-assets/:id/complete`, ({ request, params }) =>
    completeAssetUpload(request, String(params["id"])),
  ),
  get("/content-assets/:id/file", M, (ctx) => {
    const asset = found(
      ofTenant(mockDb.contentAssets, ctx.viewer.tenantId).find(
        (row) => row.id === ctx.params["id"],
      ),
    );
    if (!ctx.viewer.permissions.has(MANAGE)) {
      const visibleIds = new Set(contentItems(ctx.viewer).flatMap(assetIdsOf));
      if (!visibleIds.has(asset.id)) throw new ApiFailure("not_found");
    }
    const state = fileState();
    const finalKey = found(state.assetKeys.get(asset.id));
    const fetchToken = globalThis.crypto.randomUUID();
    const expiresAt = new Date(Date.now() + FETCH_TTL_MS).toISOString();
    state.fetchLinks.set(fetchToken, {
      key: finalKey,
      contentType: asset.contentType,
      fileName: asset.fileName,
      expiresAt,
    });
    return ok(FileLinkSchema, { url: `${STORAGE_ORIGIN}/m31/files/${fetchToken}`, expiresAt });
  }),
];

function findBytes(haystack: Uint8Array, needle: Uint8Array, from: number): number {
  outer: for (let i = from; i <= haystack.byteLength - needle.byteLength; i += 1) {
    for (let j = 0; j < needle.byteLength; j += 1) {
      if (haystack[i + j] !== needle[j]) continue outer;
    }
    return i;
  }
  return -1;
}

/** Parses RFC 7578 multipart/form-data bytes directly (avoids jsdom/undici `request.formData()` mismatch). */
async function parseMultipart(
  request: Request,
): Promise<{ fields: Map<string, string>; file: StoredObject | null } | null> {
  const match = /boundary=(?:"([^"]+)"|([^\s;]+))/i.exec(request.headers.get("content-type") ?? "");
  const boundary = match?.[1] ?? match?.[2];
  if (!boundary) return null;
  const raw = new Uint8Array(await request.arrayBuffer());
  const enc = new TextEncoder();
  const dec = new TextDecoder();
  const delim = enc.encode(`--${boundary}`);
  const sep = enc.encode("\r\n\r\n");
  const fields = new Map<string, string>();
  let file: StoredObject | null = null;
  let pos = findBytes(raw, delim, 0);
  while (pos >= 0) {
    pos += delim.byteLength;
    if (raw[pos] === 0x2d && raw[pos + 1] === 0x2d) break;
    if (raw[pos] === 0x0d && raw[pos + 1] === 0x0a) pos += 2;
    const headerEnd = findBytes(raw, sep, pos);
    if (headerEnd < 0) break;
    const headersText = dec.decode(raw.subarray(pos, headerEnd));
    const bodyStart = headerEnd + sep.byteLength;
    const nextDelim = findBytes(raw, delim, bodyStart);
    if (nextDelim < 0) break;
    const bodyEnd =
      nextDelim >= 2 && raw[nextDelim - 2] === 0x0d && raw[nextDelim - 1] === 0x0a
        ? nextDelim - 2
        : nextDelim;
    const name = /name="([^"]+)"/i.exec(headersText)?.[1];
    const partBytes = raw.slice(bodyStart, bodyEnd);
    if (name === "file") {
      const typeMatch = /^content-type:\s*([^\r\n;]+)/im.exec(headersText);
      file = { bytes: partBytes, contentType: typeMatch?.[1]?.trim() ?? "" };
    } else if (name) {
      fields.set(name, dec.decode(partBytes));
    }
    pos = nextDelim;
  }
  return { fields, file };
}

/** Signed M31 storage endpoints (`https://storage.invalid/m31/...`); mounted in MSW, excluded from `/api/v1` route export. */
export const m31StorageHandlers = [
  http.post(`${STORAGE_ORIGIN}/m31/uploads/:token`, async ({ request, params }) => {
    const state = fileState();
    const form = state.uploadForms.get(String(params["token"]));
    if (!form || Date.parse(form.expiresAt) <= Date.now())
      return new HttpResponse(null, { status: 403 });
    const parsed = await parseMultipart(request);
    if (!parsed || !parsed.file) return new HttpResponse(null, { status: 400 });
    if (parsed.fields.get("key") !== form.key) return new HttpResponse(null, { status: 403 });
    const contentType = parsed.fields.get("Content-Type") ?? parsed.file.contentType;
    state.objects.set(form.key, { bytes: parsed.file.bytes, contentType });
    return new HttpResponse(null, { status: 204 });
  }),
  http.get(`${STORAGE_ORIGIN}/m31/files/:token`, ({ params }) => {
    const state = fileState();
    const grant = state.fetchLinks.get(String(params["token"]));
    if (!grant || Date.parse(grant.expiresAt) <= Date.now())
      return new HttpResponse(null, { status: 403 });
    const obj = state.objects.get(grant.key);
    if (!obj) return new HttpResponse(null, { status: 404 });
    const safeName = grant.fileName.replace(/"/g, "");
    return new HttpResponse(new Uint8Array(obj.bytes), {
      status: 200,
      headers: {
        "Content-Type": grant.contentType,
        "Content-Disposition": `attachment; filename="${safeName}"`,
      },
    });
  }),
];
