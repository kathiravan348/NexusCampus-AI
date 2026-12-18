import type {
  CreditTransfer,
  InternationalFile,
  InternationalFilePurpose,
  InternationalFileUpload,
  InternationalFileUploadRequest,
} from "@nexus/contracts";
import { HttpResponse, http } from "msw";
import { ApiFailure, apiError, tenantDate, type Viewer } from "../context";
import { mockDb } from "../db";
import { activeProfile } from "./m53-writes";
const ORIGIN = "https://storage.invalid/m69";
interface StoredObject {
  readonly bytes: Uint8Array;
  readonly contentType: string;
}
export interface PendingInternationalFile {
  readonly id: string;
  readonly tenantId: string;
  readonly input: InternationalFileUploadRequest;
  readonly staffProfileId: string;
  readonly token: string;
  readonly expiresAt: string;
}
interface FileState {
  pending: Map<string, PendingInternationalFile>;
  objects: Map<string, StoredObject>;
  completed: Map<string, InternationalFile>;
  replays: Map<string, { hash: string; response: InternationalFileUpload | CreditTransfer }>;
  links: Map<string, { key: string; expiresAt: string }>;
  tail: Promise<unknown>;
}

const states = new WeakMap<object, FileState>();
export function fileState(): FileState {
  let state = states.get(mockDb.internationalProfiles);
  if (!state) {
    state = {
      pending: new Map(),
      objects: new Map(),
      completed: new Map(),
      replays: new Map(),
      links: new Map(),
      tail: Promise.resolve(),
    };
    states.set(mockDb.internationalProfiles, state);
  }
  return state;
}
export const objectKey = (tenantId: string, id: string) => `t/${tenantId}/M69/${id}`;
export function completedFile(tenantId: string, id: string) {
  const state = fileState();
  const row = state.completed.get(id);
  return row?.tenantId === tenantId && state.objects.has(objectKey(tenantId, id)) ? row : undefined;
}

export function signedUpload(pending: PendingInternationalFile): InternationalFileUpload {
  return {
    fileId: pending.id,
    upload: {
      url: `${ORIGIN}/uploads/${pending.token}`,
      fields: { "Content-Type": pending.input.contentType },
      expiresAt: pending.expiresAt,
    },
  };
}

export function signedFetch(row: InternationalFile) {
  const token = crypto.randomUUID();
  const expiresAt = new Date(Date.now() + 5 * 60_000).toISOString();
  fileState().links.set(token, { key: objectKey(row.tenantId, row.id), expiresAt });
  return { url: `${ORIGIN}/files/${token}`, expiresAt };
}

export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const copy = new Uint8Array(bytes);
  const digest = await crypto.subtle.digest("SHA-256", copy.buffer);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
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

export const storageHandlers = [
  http.post(`${ORIGIN}/uploads/:token`, async ({ request, params }) => {
    const state = fileState();
    const pending = [...state.pending.values()].find((row) => row.token === params["token"]);
    if (!pending || Date.parse(pending.expiresAt) <= Date.now())
      return new HttpResponse(null, { status: 403 });
    const parsed = await parseMultipart(request);
    if (!parsed?.file) return new HttpResponse(null, { status: 400 });
    if (!state.pending.has(pending.id) || Date.parse(pending.expiresAt) <= Date.now())
      return new HttpResponse(null, { status: 403 });
    state.objects.set(objectKey(pending.tenantId, pending.id), parsed.file);
    return new HttpResponse(null, { status: 204 });
  }),
  http.get(`${ORIGIN}/files/:token`, ({ params }) => {
    const state = fileState();
    const grant = state.links.get(String(params["token"]));
    if (!grant || Date.parse(grant.expiresAt) <= Date.now())
      return new HttpResponse(null, { status: 403 });
    const object = state.objects.get(grant.key);
    if (!object) return new HttpResponse(null, { status: 404 });
    return new HttpResponse(new Uint8Array(object.bytes), {
      headers: {
        "Content-Type": object.contentType,
        "Content-Disposition": "attachment",
        "Cache-Control": "no-store",
      },
    });
  }),
];

export function referencedFile(tenantId: string, id: string) {
  return (
    mockDb.internationalProfiles.some(
      (p) => p.tenantId === tenantId && p.passportFileIds.includes(id),
    ) ||
    mockDb.visaRecords.some((v) => v.tenantId === tenantId && v.fileIds.includes(id)) ||
    mockDb.creditTransfers.some((t) => t.tenantId === tenantId && t.evidenceFileIds.includes(id))
  );
}

export function checkFileIds(
  tenantId: string,
  learnerId: string,
  old: string[],
  next: string[] | undefined,
  purpose: InternationalFilePurpose,
  path: string,
) {
  const ids = next ?? [];
  if (new Set(ids).size !== ids.length)
    throw apiError(422, "invalid_request", [{ path, message: "Invalid field" }]);
  for (const id of ids) {
    if (old.includes(id)) continue;
    const row = completedFile(tenantId, id);
    if (row?.learnerId !== learnerId || row.purpose !== purpose || referencedFile(tenantId, id))
      throw apiError(422, "invalid_request", [{ path, message: "Invalid field" }]);
  }
}

export function internationalStaffId(viewer: Viewer) {
  const { tenantId, personId } = viewer;
  const today = tenantDate(tenantId, new Date());
  const staff = mockDb.roleProfiles.find(
    (p) => p.personId === personId && p.kind === "staff" && activeProfile(tenantId, today, p),
  );
  if (!staff) throw new ApiFailure("forbidden");
  return staff.id;
}
