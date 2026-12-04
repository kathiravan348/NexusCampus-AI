import type { SignedUploadForm } from "@nexus/contracts";
import { ApiRequestError } from "./client";

const PNG_SIGNATURE = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const PNG_DROP_CHUNKS: ReadonlySet<string> = new Set(["eXIf", "tEXt", "iTXt", "zTXt", "tIME"]);
const WEBP_DROP_CHUNKS: ReadonlySet<string> = new Set(["EXIF", "XMP "]);
const WEBP_IMAGE_CHUNKS: ReadonlySet<string> = new Set(["VP8 ", "VP8L", "ANMF"]);
const WEBP_EXIF_XMP_MASK = 0x08 | 0x04;

function concatBytes(parts: readonly Uint8Array[]): Uint8Array {
  let total = 0;
  for (const part of parts) total += part.byteLength;
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.byteLength;
  }
  return out;
}

function asciiAt(bytes: Uint8Array, offset: number, length: number): string {
  let out = "";
  for (let i = 0; i < length; i += 1) {
    out += String.fromCharCode(bytes[offset + i]!);
  }
  return out;
}

function readExifOrientation(payload: Uint8Array): number | undefined {
  if (payload.byteLength < 14 || asciiAt(payload, 0, 6) !== "Exif\0\0") return undefined;
  const tiff = payload.subarray(6);
  const view = new DataView(tiff.buffer, tiff.byteOffset, tiff.byteLength);
  const order = asciiAt(tiff, 0, 2);
  const littleEndian = order === "II" ? true : order === "MM" ? false : null;
  if (littleEndian === null || view.getUint16(2, littleEndian) !== 42) return undefined;
  const ifd0 = view.getUint32(4, littleEndian);
  if (ifd0 < 8 || ifd0 + 2 > tiff.byteLength) return undefined;
  const count = view.getUint16(ifd0, littleEndian);
  for (let i = 0; i < count; i += 1) {
    const entry = ifd0 + 2 + i * 12;
    if (entry + 12 > tiff.byteLength) break;
    const tag = view.getUint16(entry, littleEndian);
    const fieldType = view.getUint16(entry + 2, littleEndian);
    const fieldCount = view.getUint32(entry + 4, littleEndian);
    if (tag === 0x0112 && fieldType === 3 && fieldCount === 1) {
      const value = view.getUint16(entry + 8, littleEndian);
      return value >= 1 && value <= 8 ? value : undefined;
    }
  }
  return undefined;
}

function buildOrientationApp1(orientation: number): Uint8Array {
  return new Uint8Array([
    0xff,
    0xe1,
    0x00,
    0x22, // APP1, length 34
    0x45,
    0x78,
    0x69,
    0x66,
    0x00,
    0x00, // "Exif\0\0"
    0x4d,
    0x4d,
    0x00,
    0x2a,
    0x00,
    0x00,
    0x00,
    0x08, // TIFF "MM", 42, IFD0 @ 8
    0x00,
    0x01, // 1 IFD0 entry
    0x01,
    0x12,
    0x00,
    0x03,
    0x00,
    0x00,
    0x00,
    0x01,
    0x00,
    orientation,
    0x00,
    0x00,
    0x00,
    0x00,
    0x00,
    0x00, // next IFD = 0
  ]);
}

function findScanEnd(bytes: Uint8Array, start: number): number {
  let i = start;
  while (i < bytes.byteLength) {
    if (bytes[i] !== 0xff) {
      i += 1;
      continue;
    }
    const markerStart = i;
    while (i < bytes.byteLength && bytes[i] === 0xff) i += 1;
    if (i >= bytes.byteLength) throw new Error("Truncated JPEG scan data");
    const next = bytes[i]!;
    if (next === 0x00 || (next >= 0xd0 && next <= 0xd7)) {
      i += 1;
      continue;
    }
    return markerStart;
  }
  throw new Error("Truncated JPEG scan");
}

function stripJpeg(bytes: Uint8Array): Uint8Array {
  if (bytes.byteLength < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) {
    throw new Error("Invalid JPEG header");
  }
  const segments: Uint8Array[] = [];
  let orientation: number | undefined;
  let seenSos = false;
  let seenEoi = false;
  let pos = 2;

  while (pos < bytes.byteLength) {
    if (bytes[pos] !== 0xff) throw new Error("Invalid JPEG marker");
    while (pos < bytes.byteLength && bytes[pos] === 0xff) pos += 1;
    if (pos >= bytes.byteLength) throw new Error("Truncated JPEG marker");
    const marker = bytes[pos]!;
    pos += 1;

    if (marker === 0x00 || marker === 0xd8) throw new Error("Unexpected JPEG marker");
    if (marker === 0xd9) {
      seenEoi = true;
      break;
    }
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      segments.push(new Uint8Array([0xff, marker]));
      continue;
    }
    if (pos + 2 > bytes.byteLength) throw new Error("Truncated JPEG segment length");
    const len = (bytes[pos]! << 8) | bytes[pos + 1]!;
    const segEnd = pos + len;
    if (len < 2 || segEnd > bytes.byteLength) throw new Error("Invalid JPEG segment length");

    if (marker === 0xe1) {
      if (orientation === undefined) {
        orientation = readExifOrientation(bytes.subarray(pos + 2, segEnd));
      }
      pos = segEnd;
      continue;
    }
    if ((marker >= 0xe2 && marker <= 0xef) || marker === 0xfe) {
      pos = segEnd;
      continue;
    }
    if (marker === 0xda) {
      seenSos = true;
      const scanEnd = findScanEnd(bytes, segEnd);
      segments.push(new Uint8Array([0xff, marker]), bytes.subarray(pos, scanEnd));
      pos = scanEnd;
      continue;
    }
    segments.push(new Uint8Array([0xff, marker]), bytes.subarray(pos, segEnd));
    pos = segEnd;
  }

  if (!seenSos || !seenEoi) throw new Error("Incomplete JPEG image");
  const out: Uint8Array[] = [new Uint8Array([0xff, 0xd8])];
  if (orientation !== undefined && orientation !== 1) {
    out.push(buildOrientationApp1(orientation));
  }
  out.push(...segments, new Uint8Array([0xff, 0xd9]));
  return concatBytes(out);
}

function stripPng(bytes: Uint8Array): Uint8Array {
  if (bytes.byteLength < PNG_SIGNATURE.byteLength) throw new Error("Invalid PNG header");
  for (let i = 0; i < PNG_SIGNATURE.byteLength; i += 1) {
    if (bytes[i] !== PNG_SIGNATURE[i]) throw new Error("Invalid PNG header");
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const parts: Uint8Array[] = [bytes.subarray(0, PNG_SIGNATURE.byteLength)];
  let pos = PNG_SIGNATURE.byteLength;
  let first = true;
  let seenIdat = false;
  let seenIend = false;

  while (pos < bytes.byteLength) {
    if (pos + 12 > bytes.byteLength) throw new Error("Truncated PNG chunk");
    const len = view.getUint32(pos, false);
    const chunkEnd = pos + 12 + len;
    if (len > 0x7fffffff || chunkEnd > bytes.byteLength) {
      throw new Error("Invalid PNG chunk length");
    }
    const chunkType = asciiAt(bytes, pos + 4, 4);
    if (!/^[A-Za-z]{4}$/.test(chunkType)) throw new Error("Invalid PNG chunk type");
    if (first) {
      if (chunkType !== "IHDR" || len !== 13) throw new Error("PNG must start with IHDR");
      first = false;
    }
    if (chunkType === "IDAT") seenIdat = true;
    if (chunkType === "IEND") {
      if (len !== 0) throw new Error("Invalid PNG IEND chunk");
      parts.push(bytes.subarray(pos, chunkEnd));
      seenIend = true;
      break;
    }
    if (!PNG_DROP_CHUNKS.has(chunkType)) parts.push(bytes.subarray(pos, chunkEnd));
    pos = chunkEnd;
  }

  if (!seenIdat || !seenIend) throw new Error("Incomplete PNG image");
  return concatBytes(parts);
}

function stripWebp(bytes: Uint8Array): Uint8Array {
  if (bytes.byteLength < 12) throw new Error("Invalid WebP header");
  if (asciiAt(bytes, 0, 4) !== "RIFF" || asciiAt(bytes, 8, 4) !== "WEBP") {
    throw new Error("Invalid WebP header");
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const riffSize = view.getUint32(4, true);
  const riffEnd = 8 + riffSize;
  if (riffSize < 4 || riffEnd > bytes.byteLength) throw new Error("Invalid WebP RIFF size");

  const chunks: Uint8Array[] = [];
  let seenImage = false;
  let pos = 12;

  while (pos < riffEnd) {
    if (pos + 8 > riffEnd) throw new Error("Truncated WebP chunk header");
    const tag = asciiAt(bytes, pos, 4);
    const size = view.getUint32(pos + 4, true);
    const dataEnd = pos + 8 + size;
    if (dataEnd > riffEnd) throw new Error("Truncated WebP chunk data");
    const paddedEnd = dataEnd + (size & 1);
    if (paddedEnd > riffEnd && dataEnd !== riffEnd) {
      throw new Error("Truncated WebP chunk padding");
    }

    if (!WEBP_DROP_CHUNKS.has(tag)) {
      if (tag === "VP8X") {
        if (size !== 10) throw new Error("Invalid WebP VP8X chunk");
        const copy = bytes.slice(pos, dataEnd);
        copy[8] = copy[8]! & ~WEBP_EXIF_XMP_MASK;
        chunks.push(copy);
      } else {
        if (WEBP_IMAGE_CHUNKS.has(tag)) seenImage = true;
        chunks.push(bytes.subarray(pos, dataEnd));
        if ((size & 1) === 1) chunks.push(new Uint8Array([0x00]));
      }
    }
    pos = Math.min(paddedEnd, riffEnd);
  }

  if (!seenImage) throw new Error("WebP has no image data");
  let bodySize = 4;
  for (const chunk of chunks) bodySize += chunk.byteLength;
  const header = new Uint8Array(12);
  header.set([0x52, 0x49, 0x46, 0x46], 0);
  new DataView(header.buffer).setUint32(4, bodySize, true);
  header.set([0x57, 0x45, 0x42, 0x50], 8);
  return concatBytes([header, ...chunks]);
}

/**
 * Strips photo metadata (EXIF, GPS, comments, XMP, text chunks) on raw bytes before upload (D126, D127).
 * Preserves JPEG EXIF Orientation when not 1. Throws on unknown or malformed images so unstripped photos never upload.
 */
export function stripImageMetadata(bytes: Uint8Array, type: string): Uint8Array {
  switch (type) {
    case "image/jpeg":
      return stripJpeg(bytes);
    case "image/png":
      return stripPng(bytes);
    case "image/webp":
      return stripWebp(bytes);
    default:
      throw new Error(`Unsupported image type: ${type}`);
  }
}

/** Lowercase SHA-256 hex digest computed via Web Crypto. */
export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = await globalThis.crypto.subtle.digest("SHA-256", copy.buffer);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export interface SignedUploadOptions {
  readonly signal?: AbortSignal;
  readonly fetch?: typeof fetch;
}

/** Reads a Blob's bytes in browsers, Node and jsdom (where `Blob.prototype.arrayBuffer` may be absent). */
export async function readBlobBytes(blob: Blob): Promise<Uint8Array> {
  if (typeof blob.arrayBuffer === "function") {
    return new Uint8Array(await blob.arrayBuffer());
  }
  return new Promise<Uint8Array>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
    reader.onerror = () => reject(reader.error ?? new Error("Failed to read file"));
    reader.readAsArrayBuffer(blob);
  });
}

async function toMultipartBody(
  fields: Readonly<Record<string, string>>,
  blob: Blob,
  nativeFetch: boolean,
): Promise<{ body: BodyInit; headers?: Record<string, string> }> {
  const form = new FormData();
  for (const [name, value] of Object.entries(fields)) {
    form.append(name, value);
  }
  form.append("file", blob);

  if (!nativeFetch || typeof Response === "undefined") return { body: form };
  if ((new Response(form).headers.get("content-type") ?? "").startsWith("multipart/form-data")) {
    return { body: form };
  }

  // jsdom's FormData is not recognized by Node's undici fetch; serialize RFC 7578 multipart bytes directly.
  const boundary = `----nexus${globalThis.crypto.randomUUID().replace(/-/g, "")}`;
  const enc = new TextEncoder();
  const parts: Uint8Array[] = [];
  for (const [name, value] of Object.entries(fields)) {
    parts.push(
      enc.encode(
        `--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`,
      ),
    );
  }
  const fileBytes = await readBlobBytes(blob);
  const type = blob.type || "application/octet-stream";
  parts.push(
    enc.encode(
      `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="upload"\r\nContent-Type: ${type}\r\n\r\n`,
    ),
    fileBytes,
    enc.encode(`\r\n--${boundary}--\r\n`),
  );
  const body = concatBytes(parts);
  const copy = new Uint8Array(body.byteLength);
  copy.set(body);
  return {
    body: copy.buffer,
    headers: { "Content-Type": `multipart/form-data; boundary=${boundary}` },
  };
}

/**
 * Sends a file directly to the object store's presigned POST form (fields first, `file` last),
 * with plain `fetch` and no auth headers or cookies (D126).
 */
export async function postToSignedUpload(
  upload: Pick<SignedUploadForm, "url" | "fields">,
  blob: Blob,
  options?: SignedUploadOptions,
): Promise<void> {
  const { body, headers } = await toMultipartBody(
    upload.fields,
    blob,
    options?.fetch === undefined,
  );
  const doFetch = options?.fetch ?? ((...args: Parameters<typeof fetch>) => fetch(...args));
  let response: Response;
  try {
    response = await doFetch(upload.url, {
      method: "POST",
      body,
      credentials: "omit",
      ...(headers ? { headers } : {}),
      ...(options?.signal ? { signal: options.signal } : {}),
    });
  } catch (cause) {
    if (cause instanceof DOMException && cause.name === "AbortError") throw cause;
    throw new ApiRequestError(0, { code: "internal", message: "Network unreachable" }, true);
  }

  if (!response.ok) {
    throw new ApiRequestError(response.status, {
      code: "internal",
      message: `Upload failed (${response.status})`,
    });
  }
}
