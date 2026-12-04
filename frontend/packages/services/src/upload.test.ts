import { describe, expect, it, vi } from "vitest";
import { ApiRequestError } from "./client";
import { postToSignedUpload, sha256Hex, stripImageMetadata } from "./upload";

function concat(...parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((sum, part) => sum + part.byteLength, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.byteLength;
  }
  return out;
}

function ascii(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

function u16be(value: number): Uint8Array {
  return new Uint8Array([(value >> 8) & 0xff, value & 0xff]);
}

function u32be(value: number): Uint8Array {
  const out = new Uint8Array(4);
  new DataView(out.buffer).setUint32(0, value, false);
  return out;
}

function u32le(value: number): Uint8Array {
  const out = new Uint8Array(4);
  new DataView(out.buffer).setUint32(0, value, true);
  return out;
}

function jpegSegment(marker: number, payload: Uint8Array): Uint8Array {
  return concat(new Uint8Array([0xff, marker]), u16be(payload.byteLength + 2), payload);
}

/** Builds a valid EXIF APP1 containing Orientation and a GPS marker string ("GPS_SECRET_LAT_LON"). */
function exifApp1WithGps(orientation: number, littleEndian = false): Uint8Array {
  const gpsSecret = ascii("GPS_SECRET_LAT_LON");
  const tiffSize = 8 + 2 + 2 * 12 + 4 + gpsSecret.byteLength;
  const tiff = new Uint8Array(tiffSize);
  const view = new DataView(tiff.buffer);
  tiff.set(ascii(littleEndian ? "II" : "MM"), 0);
  view.setUint16(2, 42, littleEndian);
  view.setUint32(4, 8, littleEndian);
  view.setUint16(8, 2, littleEndian); // 2 IFD0 entries
  // Entry 0: Orientation (0x0112), SHORT (3), count 1
  view.setUint16(10, 0x0112, littleEndian);
  view.setUint16(12, 3, littleEndian);
  view.setUint32(14, 1, littleEndian);
  view.setUint16(18, orientation, littleEndian);
  // Entry 1: ImageDescription (0x010e) pointing to GPS_SECRET_LAT_LON
  const gpsOffset = 8 + 2 + 2 * 12 + 4;
  view.setUint16(22, 0x010e, littleEndian);
  view.setUint16(24, 2, littleEndian);
  view.setUint32(26, gpsSecret.byteLength, littleEndian);
  view.setUint32(30, gpsOffset, littleEndian);
  view.setUint32(34, 0, littleEndian);
  tiff.set(gpsSecret, gpsOffset);
  return jpegSegment(0xe1, concat(ascii("Exif\0\0"), tiff));
}

function minimalJpeg(extraSegments: Uint8Array[] = []): Uint8Array {
  const app0 = jpegSegment(
    0xe0,
    concat(ascii("JFIF\0"), new Uint8Array([1, 1, 0, 0, 1, 0, 1, 0, 0])),
  );
  const sof0 = jpegSegment(0xc0, new Uint8Array([8, 0, 1, 0, 1, 1, 1, 0x11, 0]));
  const sosHeader = jpegSegment(0xda, new Uint8Array([1, 1, 0, 0, 63, 0]));
  // Entropy scan containing byte-stuffed 0xFF 0x00 and a restart marker 0xFF 0xD0.
  const scanData = new Uint8Array([0x12, 0xff, 0x00, 0x34, 0xff, 0xd0, 0x56]);
  return concat(
    new Uint8Array([0xff, 0xd8]),
    app0,
    ...extraSegments,
    sof0,
    sosHeader,
    scanData,
    new Uint8Array([0xff, 0xd9]),
  );
}

function pngChunk(type: string, data: Uint8Array): Uint8Array {
  return concat(u32be(data.byteLength), ascii(type), data, u32be(0x12345678));
}

function webpChunk(fourcc: string, data: Uint8Array): Uint8Array {
  const pad = data.byteLength & 1 ? new Uint8Array([0]) : new Uint8Array(0);
  return concat(ascii(fourcc), u32le(data.byteLength), data, pad);
}

function buildWebp(chunks: Uint8Array[]): Uint8Array {
  const body = concat(...chunks);
  return concat(ascii("RIFF"), u32le(4 + body.byteLength), ascii("WEBP"), body);
}

function containsAscii(haystack: Uint8Array, needle: string): boolean {
  const text = new TextDecoder("latin1").decode(haystack);
  return text.includes(needle);
}

describe("stripImageMetadata", () => {
  it("strips GPS EXIF, APP2–APP15 and COM from JPEG while preserving orientation 6", () => {
    const xmp = jpegSegment(0xe1, ascii("http://ns.adobe.com/xap/1.0/\0SECRET_XMP"));
    const app2 = jpegSegment(0xe2, ascii("ICC_PROFILE_SECRET"));
    const comment = jpegSegment(0xfe, ascii("CAMERA_COMMENT_SECRET"));
    const input = minimalJpeg([exifApp1WithGps(6, true), xmp, app2, comment]);

    const stripped = stripImageMetadata(input, "image/jpeg");

    expect(containsAscii(stripped, "GPS_SECRET_LAT_LON")).toBe(false);
    expect(containsAscii(stripped, "SECRET_XMP")).toBe(false);
    expect(containsAscii(stripped, "ICC_PROFILE_SECRET")).toBe(false);
    expect(containsAscii(stripped, "CAMERA_COMMENT_SECRET")).toBe(false);
    // APP0 (JFIF) and minimal APP1 holding only Orientation 6 remain.
    expect(containsAscii(stripped, "JFIF")).toBe(true);
    expect(containsAscii(stripped, "Exif\0\0")).toBe(true);
    // Minimal APP1 starts right after SOI (FF D8): length 34 (0x0022), orientation byte 6.
    expect(Array.from(stripped.slice(0, 6))).toEqual([0xff, 0xd8, 0xff, 0xe1, 0x00, 0x22]);
    expect(stripped[31]).toBe(6);
    // Re-stripping is idempotent and keeps orientation 6.
    expect(stripImageMetadata(stripped, "image/jpeg")).toEqual(stripped);
  });

  it("drops APP1 completely when JPEG orientation is 1 or absent", () => {
    const orient1 = minimalJpeg([exifApp1WithGps(1, false)]);
    const stripped = stripImageMetadata(orient1, "image/jpeg");
    expect(containsAscii(stripped, "GPS_SECRET_LAT_LON")).toBe(false);
    expect(containsAscii(stripped, "Exif\0\0")).toBe(false);
    expect(Array.from(stripped.slice(0, 4))).toEqual([0xff, 0xd8, 0xff, 0xe0]);
  });

  it("strips eXIf, tEXt, iTXt, zTXt and tIME from PNG while leaving image data unchanged", () => {
    const sig = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const ihdr = pngChunk("IHDR", new Uint8Array([0, 0, 0, 1, 0, 0, 0, 1, 8, 2, 0, 0, 0]));
    const idatBytes = new Uint8Array([0x78, 0x9c, 0x63, 0x60, 0x00, 0x00, 0x00, 0x02, 0x00, 0x01]);
    const idat = pngChunk("IDAT", idatBytes);
    const iend = pngChunk("IEND", new Uint8Array(0));
    const input = concat(
      sig,
      ihdr,
      pngChunk("eXIf", ascii("EXIF_GPS_PNG")),
      pngChunk("tEXt", ascii("Author\0SecretName")),
      pngChunk("iTXt", ascii("Comment\0\0\0\0SecretI18n")),
      pngChunk("zTXt", ascii("Raw\0\0SecretZip")),
      pngChunk("tIME", new Uint8Array([0x07, 0xea, 7, 6, 5, 1, 0])),
      idat,
      iend,
    );

    const stripped = stripImageMetadata(input, "image/png");
    const expected = concat(sig, ihdr, idat, iend);

    expect(stripped).toEqual(expected);
    expect(containsAscii(stripped, "EXIF_GPS_PNG")).toBe(false);
    expect(containsAscii(stripped, "SecretName")).toBe(false);
  });

  it("strips EXIF and XMP chunks from WebP, fixes RIFF size and clears VP8X EXIF/XMP flags", () => {
    // VP8X flags: ICC (0x20) | Alpha (0x10) | EXIF (0x08) | XMP (0x04) = 0x3c.
    const vp8xData = new Uint8Array([0x3c, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    const vp8lData = new Uint8Array([0x2f, 0x00, 0x00, 0x00, 0x00, 0x01, 0x02]); // odd length (7)
    const input = buildWebp([
      webpChunk("VP8X", vp8xData),
      webpChunk("VP8L", vp8lData),
      webpChunk("EXIF", ascii("WEBP_EXIF_GPS")),
      webpChunk("XMP ", ascii("<x:xmpmeta>SECRET</x:xmpmeta>")),
    ]);

    const stripped = stripImageMetadata(input, "image/webp");

    expect(containsAscii(stripped, "WEBP_EXIF_GPS")).toBe(false);
    expect(containsAscii(stripped, "SECRET")).toBe(false);
    expect(containsAscii(stripped, "EXIF")).toBe(false);
    expect(containsAscii(stripped, "XMP ")).toBe(false);

    // RIFF size equals total length - 8.
    const view = new DataView(stripped.buffer, stripped.byteOffset, stripped.byteLength);
    expect(view.getUint32(4, true)).toBe(stripped.byteLength - 8);
    // VP8X keeps ICC (0x20) and Alpha (0x10) while clearing EXIF (0x08) and XMP (0x04).
    expect(stripped[20]).toBe(0x30);
    // VP8L payload is byte-for-byte unchanged.
    const vp8lStart = 12 + 18 + 8;
    expect(stripped.slice(vp8lStart, vp8lStart + vp8lData.byteLength)).toEqual(vp8lData);
  });

  it("throws on unknown types and broken or mismatched images", () => {
    const validJpeg = minimalJpeg();
    expect(() => stripImageMetadata(validJpeg, "image/gif")).toThrow();
    expect(() => stripImageMetadata(validJpeg, "image/png")).toThrow();
    expect(() => stripImageMetadata(new Uint8Array(0), "image/jpeg")).toThrow();
    expect(() =>
      stripImageMetadata(new Uint8Array([0xff, 0xd8, 0xff, 0xd9]), "image/jpeg"),
    ).toThrow();
    expect(() => stripImageMetadata(validJpeg.slice(0, -2), "image/jpeg")).toThrow();
    expect(() =>
      stripImageMetadata(
        new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
        "image/png",
      ),
    ).toThrow();
    expect(() => stripImageMetadata(ascii("RIFF\x04\x00\x00\x00WEBP"), "image/webp")).toThrow();
  });
});

describe("sha256Hex", () => {
  it("computes the standard lowercase SHA-256 hex digest", async () => {
    expect(await sha256Hex(ascii("abc"))).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
    // Works on a subarray slice over a larger buffer.
    const padded = ascii("xxabcyy");
    expect(await sha256Hex(padded.subarray(2, 5))).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
  });
});

describe("postToSignedUpload", () => {
  it("sends fields first and file last using plain fetch with no auth header or cookies", async () => {
    let capturedUrl = "";
    let capturedInit: RequestInit | undefined;
    const mockFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      capturedUrl = String(input);
      capturedInit = init;
      return new Response(null, { status: 204 });
    });

    const blob = new Blob([ascii("hello")], { type: "image/jpeg" });
    await postToSignedUpload(
      {
        url: "https://storage.invalid/uploads/tok-1",
        fields: { key: "t/1/m91/obj_1", "Content-Type": "image/jpeg", policy: "p" },
      },
      blob,
      { fetch: mockFetch as unknown as typeof fetch },
    );

    expect(capturedUrl).toBe("https://storage.invalid/uploads/tok-1");
    expect(capturedInit?.method).toBe("POST");
    expect(capturedInit?.credentials).toBe("omit");
    expect(capturedInit?.headers).toBeUndefined();
    expect(capturedInit?.body).toBeInstanceOf(FormData);
    const keys = Array.from((capturedInit?.body as FormData).keys());
    expect(keys).toEqual(["key", "Content-Type", "policy", "file"]);
  });

  it("throws ApiRequestError on non-OK storage responses without leaking the signed url", async () => {
    const mockFetch = vi.fn(async () => new Response("Denied", { status: 403 }));
    const err = await postToSignedUpload(
      { url: "https://storage.invalid/uploads/secret-token", fields: { key: "k" } },
      new Blob(["x"]),
      { fetch: mockFetch as unknown as typeof fetch },
    ).catch((e: unknown) => e);

    expect(err).toBeInstanceOf(ApiRequestError);
    expect((err as ApiRequestError).status).toBe(403);
    expect((err as Error).message).not.toContain("secret-token");
  });
});
