import {
  WellbeingFileSchema,
  WellbeingFileUploadRequestSchema,
  type WellbeingFile,
  type WellbeingFileUpload,
  type WellbeingFileUploadRequest,
} from "@nexus/contracts";
import { http, HttpResponse } from "msw";
import {
  ApiFailure,
  entitled,
  failureResponse,
  readViewer,
  tenantDate,
  type Viewer,
} from "../context";
import { mockDb } from "../db";
import { applyScenario, readScenario } from "../scenarios";
import { sha256Hex } from "./m61-file-store";
import { invalidWellbeingInput, SAFEGUARDING } from "./m62-writes";
import { API_BASE } from "./route";
import { appendAudit } from "./write";

const STORAGE = "https://storage.invalid/m62";

type Pending = {
  tenantId: string;
  staffId: string;
  input: WellbeingFileUploadRequest;
  token: string;
  expiresAt: string;
  bytes?: Uint8Array;
  contentType?: string;
};
type Stored = {
  row: WellbeingFile;
  bytes: Uint8Array;
  token: string;
  expiresAt: string;
};
type State = {
  pending: Map<string, Pending>;
  completed: Map<string, Stored>;
  replays: Map<string, { hash: string; response: WellbeingFileUpload }>;
  tail: Promise<unknown>;
};

const states = new WeakMap<object, State>();
function state() {
  const key = mockDb.riskSignalSettings;
  let current = states.get(key);
  if (!current) {
    current = {
      pending: new Map(),
      completed: new Map(),
      replays: new Map(),
      tail: Promise.resolve(),
    };
    states.set(key, current);
  }
  return current;
}

function completed(tenantId: string, id: string) {
  const stored = state().completed.get(id);
  return stored?.row.tenantId === tenantId ? stored : undefined;
}

export function checkPiaFile(tenantId: string, id: string | null) {
  if (id !== null && !completed(tenantId, id)) throw invalidWellbeingInput("piaFileId");
}

async function run(
  request: Request,
  handler: (viewer: Viewer, staffId: string) => Promise<Response>,
) {
  const early = await applyScenario(readScenario(request));
  if (early) return early;
  try {
    const viewer = readViewer(request);
    if (!entitled(viewer.tenantId, "M62")) throw new ApiFailure("module_disabled");
    if (!viewer.permissions.has(SAFEGUARDING)) throw new ApiFailure("forbidden");
    const today = tenantDate(viewer.tenantId, new Date());
    const staff = mockDb.roleProfiles.find(
      (row) =>
        row.tenantId === viewer.tenantId &&
        row.personId === viewer.personId &&
        row.kind === "staff" &&
        row.status === "active" &&
        row.effectiveFrom <= today &&
        (row.effectiveTo === null || row.effectiveTo >= today),
    );
    if (!staff) throw new ApiFailure("forbidden");
    const current = state();
    const work = current.tail.then(() => handler(viewer, staff.id));
    current.tail = work.catch(() => undefined);
    return await work;
  } catch (error) {
    if (error instanceof ApiFailure) return failureResponse(error);
    if (error instanceof Response) return error;
    throw error;
  }
}

function audit(viewer: Viewer, id: string, fields: string[], read = false) {
  return appendAudit(viewer, {
    module: "M62",
    action: read ? "m62.wellbeing.read" : SAFEGUARDING,
    targetType: "wellbeingFile",
    targetId: id,
    fields,
  });
}

function initiate(request: Request) {
  return run(request, async (viewer, staffId) => {
    const key = request.headers.get("Idempotency-Key")?.trim();
    if (!key || key.length > 128 || /[^\x20-\x7e]/.test(key))
      throw invalidWellbeingInput("Idempotency-Key");
    const raw = await request.text();
    const hash = await sha256Hex(new TextEncoder().encode(raw));
    const replayKey = JSON.stringify([viewer.tenantId, viewer.userId, key]);
    const current = state();
    const replay = current.replays.get(replayKey);
    if (replay) {
      if (replay.hash !== hash) throw new ApiFailure("conflict");
      return HttpResponse.json(replay.response, { status: 201 });
    }
    let body: unknown;
    try {
      body = JSON.parse(raw);
    } catch {
      throw invalidWellbeingInput("body");
    }
    const parsed = WellbeingFileUploadRequestSchema.safeParse(body);
    if (!parsed.success)
      throw invalidWellbeingInput(
        ...parsed.error.issues.map((issue) => issue.path.join(".") || "body"),
      );
    const id = crypto.randomUUID();
    const token = crypto.randomUUID();
    const expiresAt = new Date(Date.now() + 15 * 60_000).toISOString();
    const input = parsed.data;
    const response: WellbeingFileUpload = {
      fileId: id,
      upload: {
        url: `${STORAGE}/upload`,
        fields: { key: id, token, "Content-Type": input.contentType },
        expiresAt,
      },
    };
    await audit(viewer, id, ["purpose", "contentType", "sizeBytes"]);
    current.pending.set(id, { tenantId: viewer.tenantId, staffId, input, token, expiresAt });
    current.replays.set(replayKey, { hash, response });
    return HttpResponse.json(response, { status: 201 });
  });
}

function complete(request: Request, id: string) {
  return run(request, async (viewer) => {
    const current = state();
    const existing = completed(viewer.tenantId, id);
    if (existing) return HttpResponse.json(existing.row);
    const pending = current.pending.get(id);
    if (!pending || pending.tenantId !== viewer.tenantId) throw new ApiFailure("not_found");
    const bytes = pending.bytes;
    if (!bytes) throw new ApiFailure("conflict");
    const { sha256, ...metadata } = pending.input;
    const paths: string[] = [];
    if (bytes.byteLength !== metadata.sizeBytes) paths.push("sizeBytes");
    if (pending.contentType !== metadata.contentType) paths.push("contentType");
    if ((await sha256Hex(bytes)) !== sha256) paths.push("sha256");
    if (paths.length) {
      delete pending.bytes;
      throw invalidWellbeingInput(...paths);
    }
    const row = WellbeingFileSchema.parse({
      ...metadata,
      id,
      tenantId: viewer.tenantId,
      uploadedByStaffProfileId: pending.staffId,
      completedAt: new Date().toISOString(),
    });
    await audit(viewer, id, Object.keys(row));
    current.pending.delete(id);
    current.completed.set(id, { row, bytes, token: "", expiresAt: "" });
    return HttpResponse.json(row);
  });
}

function link(request: Request, id: string) {
  return run(request, async (viewer) => {
    const stored = completed(viewer.tenantId, id);
    if (!stored) throw new ApiFailure("not_found");
    stored.token = crypto.randomUUID();
    stored.expiresAt = new Date(Date.now() + 5 * 60_000).toISOString();
    await audit(viewer, id, [], true);
    const url = new URL(`${STORAGE}/file`);
    url.searchParams.set("id", id);
    url.searchParams.set("token", stored.token);
    return HttpResponse.json(
      { url: url.href, expiresAt: stored.expiresAt },
      { headers: { "Cache-Control": "no-store" } },
    );
  });
}

function findBytes(haystack: Uint8Array, needle: Uint8Array, from: number): number {
  outer: for (let i = from; i <= haystack.byteLength - needle.byteLength; i += 1) {
    for (let j = 0; j < needle.byteLength; j += 1) {
      if (haystack[i + j] !== needle[j]) continue outer;
    }
    return i;
  }
  return -1;
}

type StoredObject = { bytes: Uint8Array; contentType: string };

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

export const m62FileHandlers = [
  http.post(`*${API_BASE}/wellbeing-files/uploads`, ({ request }) => initiate(request)),
  http.post(`*${API_BASE}/wellbeing-files/:id/complete`, ({ request, params }) =>
    complete(request, String(params["id"])),
  ),
  http.get(`*${API_BASE}/wellbeing-files/:id/file`, ({ request, params }) =>
    link(request, String(params["id"])),
  ),
  http.post(`${STORAGE}/upload`, async ({ request }) => {
    const parsed = await parseMultipart(request);
    if (!parsed) return new HttpResponse(null, { status: 400 });
    const pending = state().pending.get(parsed.fields.get("key") ?? "");
    const file = parsed.file;
    if (
      !pending ||
      pending.token !== parsed.fields.get("token") ||
      Date.parse(pending.expiresAt) < Date.now()
    )
      return new HttpResponse(null, { status: 403 });
    if (!file || file.bytes.byteLength > 10 * 1024 * 1024)
      return new HttpResponse(null, { status: 400 });
    pending.bytes = file.bytes;
    pending.contentType = file.contentType;
    return new HttpResponse(null, { status: 204 });
  }),
  http.get(`${STORAGE}/file`, ({ request }) => {
    const url = new URL(request.url);
    const stored = state().completed.get(url.searchParams.get("id") ?? "");
    if (
      !stored ||
      stored.token !== url.searchParams.get("token") ||
      Date.parse(stored.expiresAt) < Date.now()
    )
      return new HttpResponse(null, { status: 403 });
    return new HttpResponse(new Uint8Array(stored.bytes).buffer, {
      headers: { "Content-Type": stored.row.contentType, "Cache-Control": "no-store" },
    });
  }),
];
