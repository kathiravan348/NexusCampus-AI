import {
  ContentAssetSchema,
  ContentAssetUploadSchema,
  FileLinkSchema,
  pageSchema,
  type ContentAssetUpload,
} from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { MOCK_HEADER, permissionsOf } from "../context";
import { mockDb, resetMockDb } from "../db";
import { CONTENT_ASSET, CONTENT_ITEM, LEARNER, TENANT, USER } from "../fixtures";
import { roleId } from "../fixtures/ids";
import { server } from "../node";

const rv = TENANT.riverside;
const ls = TENANT.littleSteps;

function managerOf(tenantId: string) {
  return mockDb.users.find(
    (row) => row.tenantId === tenantId && permissionsOf(row.id).has("m31.content.manage"),
  )!.id;
}

function makeLearner(tenantId: string, userId: string, personId: string) {
  mockDb.users = mockDb.users.map((row) =>
    row.tenantId === tenantId && row.id === userId ? { ...row, personId } : row,
  );
  const assignment = mockDb.roleAssignments.find(
    (row) => row.tenantId === tenantId && row.userId === userId,
  )!;
  mockDb.roleAssignments = mockDb.roleAssignments.filter((row) => row.userId !== userId);
  mockDb.roleAssignments.push({ ...assignment, roleId: roleId(tenantId, "learner") });
  return userId;
}

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = await globalThis.crypto.subtle.digest("SHA-256", copy.buffer);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

function api(
  path: string,
  tenantId: string,
  userId: string,
  init?: { method?: "GET" | "POST"; body?: string; key?: string },
) {
  return fetch(`http://localhost/api/v1${path}`, {
    method: init?.method ?? "GET",
    ...(init?.body !== undefined ? { body: init.body } : {}),
    headers: {
      [MOCK_HEADER.tenant]: tenantId,
      [MOCK_HEADER.user]: userId,
      ...(init?.key !== undefined ? { "Idempotency-Key": init.key } : {}),
    },
  });
}

function postMultipart(
  upload: ContentAssetUpload["upload"],
  bytes: Uint8Array,
  contentType: string,
  overrideFields?: Record<string, string>,
) {
  const boundary = "----m31testboundary";
  const enc = new TextEncoder();
  const fields = overrideFields ?? upload.fields;
  const parts: Uint8Array[] = [];
  for (const [name, value] of Object.entries(fields)) {
    parts.push(
      enc.encode(
        `--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`,
      ),
    );
  }
  parts.push(
    enc.encode(
      `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="upload"\r\nContent-Type: ${contentType}\r\n\r\n`,
    ),
    bytes,
    enc.encode(`\r\n--${boundary}--\r\n`),
  );
  const total = parts.reduce((sum, part) => sum + part.byteLength, 0);
  const body = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    body.set(part, offset);
    offset += part.byteLength;
  }
  return fetch(upload.url, {
    method: "POST",
    body,
    headers: { "Content-Type": `multipart/form-data; boundary=${boundary}` },
  });
}

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  server.resetHandlers();
  resetMockDb();
});
afterAll(() => server.close());

describe("M31 content asset upload and file handlers", () => {
  it("completes a two-step SVG upload, hides pending state, promotes bytes, and serves attachment links", async () => {
    const user = managerOf(rv);
    const svgBytes = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"></svg>');
    const digest = await sha256Hex(svgBytes);
    const reqBody = JSON.stringify({
      kind: "image",
      fileName: "diagram.svg",
      contentType: "image/svg+xml",
      sizeBytes: svgBytes.byteLength,
      sha256: digest,
    });

    const initRes = await api("/content-assets/uploads", rv, user, {
      method: "POST",
      body: reqBody,
      key: "m31-up-1",
    });
    expect(initRes.status).toBe(201);
    const initiated = ContentAssetUploadSchema.parse(await initRes.json());
    expect(initiated.upload.url).toMatch(/^https:\/\/storage\.invalid\/m31\/uploads\//);

    // Same key + same body replays the original 201 form; different body returns 409.
    const replay = await api("/content-assets/uploads", rv, user, {
      method: "POST",
      body: reqBody,
      key: "m31-up-1",
    });
    expect(replay.status).toBe(201);
    expect(await replay.json()).toEqual(initiated);
    const conflict = await api("/content-assets/uploads", rv, user, {
      method: "POST",
      body: JSON.stringify({ ...JSON.parse(reqBody), fileName: "other.svg" }),
      key: "m31-up-1",
    });
    expect(conflict.status).toBe(409);

    // Pending asset is hidden from list, file link, and lesson references.
    const listBefore = pageSchema(ContentAssetSchema).parse(
      await (await api("/content-assets", rv, user)).json(),
    );
    expect(listBefore.items.map((a) => a.id)).not.toContain(initiated.contentAssetId);
    expect((await api(`/content-assets/${initiated.contentAssetId}/file`, rv, user)).status).toBe(
      404,
    );

    // Upload bytes to signed storage URL and complete.
    const putRes = await postMultipart(initiated.upload, svgBytes, "image/svg+xml");
    expect(putRes.status).toBe(204);
    const completeRes = await api(
      `/content-assets/${initiated.contentAssetId}/complete`,
      rv,
      user,
      {
        method: "POST",
      },
    );
    expect(completeRes.status).toBe(200);
    const asset = ContentAssetSchema.parse(await completeRes.json());
    expect(asset).toMatchObject({
      id: initiated.contentAssetId,
      kind: "image",
      contentType: "image/svg+xml",
      sha256: digest,
    });

    // Subsequent complete is idempotent, and re-uploading to the old form cannot alter promoted bytes (D128).
    const repeat = await api(`/content-assets/${asset.id}/complete`, rv, user, { method: "POST" });
    expect(repeat.status).toBe(200);
    expect(await repeat.json()).toEqual(asset);
    const tampered = new TextEncoder().encode("TAMPERED");
    expect((await postMultipart(initiated.upload, tampered, "image/svg+xml")).status).toBe(204);

    // Signed download serves original SVG bytes with attachment disposition.
    const linkRes = await api(`/content-assets/${asset.id}/file`, rv, user);
    expect(linkRes.status).toBe(200);
    const link = FileLinkSchema.parse(await linkRes.json());
    expect(link.url).toMatch(/^https:\/\/storage\.invalid\/m31\/files\//);
    const fileRes = await fetch(link.url);
    expect(fileRes.status).toBe(200);
    expect(fileRes.headers.get("content-type")).toBe("image/svg+xml");
    expect(fileRes.headers.get("content-disposition")).toBe('attachment; filename="diagram.svg"');
    expect(new Uint8Array(await fileRes.arrayBuffer())).toEqual(svgBytes);
  });

  it("enforces 403, 400, 404, 422 order and rejects mismatched bytes on complete", async () => {
    const user = managerOf(rv);
    const vtt = new TextEncoder().encode("WEBVTT\n\n00:00.000 --> 00:01.000\nHi\n");
    const digest = await sha256Hex(vtt);
    const req = {
      kind: "captions",
      fileName: "captions.vtt",
      contentType: "text/vtt",
      sizeBytes: vtt.byteLength,
      sha256: digest,
    };

    // Missing key returns 400 before body validation.
    expect(
      (await api("/content-assets/uploads", rv, user, { method: "POST", body: "{}" })).status,
    ).toBe(400);

    // Invalid kind/type returns 422 without echoing submitted fields.
    const secretName = "secret-file-name.pdf";
    const badRes = await api("/content-assets/uploads", rv, user, {
      method: "POST",
      key: "bad-1",
      body: JSON.stringify({
        ...req,
        kind: "captions",
        contentType: "application/pdf",
        fileName: secretName,
      }),
    });
    expect(badRes.status).toBe(422);
    const badBody = await badRes.json();
    expect(badBody).toMatchObject({
      error: { code: "invalid_request", details: [{ path: "contentType" }] },
    });
    expect(JSON.stringify(badBody)).not.toContain(secretName);

    // Start valid upload; complete before bytes or with wrong bytes returns 422 at path file and keeps pending.
    const init = ContentAssetUploadSchema.parse(
      await (
        await api("/content-assets/uploads", rv, user, {
          method: "POST",
          key: "vtt-1",
          body: JSON.stringify(req),
        })
      ).json(),
    );
    const missingObj = await api(`/content-assets/${init.contentAssetId}/complete`, rv, user, {
      method: "POST",
    });
    expect(missingObj.status).toBe(422);
    expect(await missingObj.json()).toMatchObject({ error: { details: [{ path: "file" }] } });

    await postMultipart(init.upload, new TextEncoder().encode("WRONG"), "text/vtt");
    const badBytes = await api(`/content-assets/${init.contentAssetId}/complete`, rv, user, {
      method: "POST",
    });
    expect(badBytes.status).toBe(422);

    // Foreign tenant and metadata-only seeded asset return 404.
    expect(
      (
        await api(`/content-assets/${init.contentAssetId}/complete`, ls, managerOf(ls), {
          method: "POST",
        })
      ).status,
    ).toBe(404);
    expect(
      (
        await api(`/content-assets/${CONTENT_ASSET.rvFractionClip}/complete`, rv, user, {
          method: "POST",
        })
      ).status,
    ).toBe(404);
    expect(
      (await api(`/content-assets/${CONTENT_ASSET.rvFractionClip}/file`, rv, user)).status,
    ).toBe(404);

    // Non-manager gets 403 on upload and complete; disabled module gets 403 module_disabled.
    const learner = mockDb.learners.find((row) => row.id === LEARNER.rvMia)!;
    const learnerUser = makeLearner(rv, USER.rvTom, learner.personId);
    expect(
      (await api("/content-assets/uploads", rv, learnerUser, { method: "POST", body: "{}" }))
        .status,
    ).toBe(403);
    expect(
      (
        await api(`/content-assets/${init.contentAssetId}/complete`, rv, learnerUser, {
          method: "POST",
        })
      ).status,
    ).toBe(403);

    mockDb.entitlements = mockDb.entitlements.filter(
      (e) => e.tenantId !== rv || e.moduleId !== "M31",
    );
    const disabled = await api("/content-assets/uploads", rv, user, { method: "POST", body: "{}" });
    expect(disabled.status).toBe(403);
    expect(await disabled.json()).toMatchObject({ error: { code: "module_disabled" } });
  });

  it("limits signed file links for learners to assets referenced by published items", async () => {
    const manager = managerOf(rv);
    const bytes = new Uint8Array([0x50, 0x4b, 0x05, 0x06, 1, 2, 3, 4]);
    const digest = await sha256Hex(bytes);
    const init = ContentAssetUploadSchema.parse(
      await (
        await api("/content-assets/uploads", rv, manager, {
          method: "POST",
          key: "zip-1",
          body: JSON.stringify({
            kind: "package",
            fileName: "scorm.zip",
            contentType: "application/zip",
            sizeBytes: bytes.byteLength,
            sha256: digest,
          }),
        })
      ).json(),
    );
    expect((await postMultipart(init.upload, bytes, "application/zip")).status).toBe(204);
    const asset = ContentAssetSchema.parse(
      await (
        await api(`/content-assets/${init.contentAssetId}/complete`, rv, manager, {
          method: "POST",
        })
      ).json(),
    );

    const learner = mockDb.learners.find((row) => row.id === LEARNER.rvMia)!;
    const learnerUser = makeLearner(rv, USER.rvTom, learner.personId);

    // Unreferenced uploaded asset is hidden from learner (404) and foreign tenant (404).
    expect((await api(`/content-assets/${asset.id}/file`, rv, learnerUser)).status).toBe(404);
    expect((await api(`/content-assets/${asset.id}/file`, ls, managerOf(ls))).status).toBe(404);

    // Once referenced by a published item, the learner can fetch the signed file link.
    const idx = mockDb.contentItems.findIndex((row) => row.id === CONTENT_ITEM.rvWaterVideo);
    mockDb.contentItems[idx] = { ...mockDb.contentItems[idx]!, assetId: asset.id };
    const linkRes = await api(`/content-assets/${asset.id}/file`, rv, learnerUser);
    expect(linkRes.status).toBe(200);
    expect(FileLinkSchema.parse(await linkRes.json()).url).toMatch(
      /^https:\/\/storage\.invalid\/m31\/files\//,
    );
  });
});
