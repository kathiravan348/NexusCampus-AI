import {
  FileLinkSchema,
  VisitorBadgeSchema,
  VisitorPassSchema,
  VisitorPhotoUploadSchema,
} from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import { TENANT, USER } from "../fixtures";
import { server } from "../node";
import { sha256Hex } from "./m61-file-store";

const picture = new TextEncoder().encode("test picture");
const nb = TENANT.northbridge;

function call(path: string, body?: unknown, tenantId: string = nb, userId: string = USER.nbRobert) {
  return fetch(`http://localhost/api/v1/visitor-passes/${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: {
      [MOCK_HEADER.tenant]: tenantId,
      [MOCK_HEADER.user]: userId,
      "Content-Type": "application/json",
      "Idempotency-Key": crypto.randomUUID(),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

async function json(response: Response, status = 200): Promise<unknown> {
  expect(response.status).toBe(status);
  return response.json();
}

const declared = async () => ({
  contentType: "image/jpeg",
  sizeBytes: picture.byteLength,
  sha256: await sha256Hex(picture),
});

/** A pass of Northbridge in the given state. */
function passIn(status: "pre_registered" | "checked_in") {
  const row = mockDb.visitorPasses.find((p) => p.tenantId === nb)!;
  const inside = status === "checked_in";
  const pass = VisitorPassSchema.parse({
    ...row,
    status,
    checkedInAt: inside ? row.createdAt : null,
    checkedOutAt: null,
    deniedReason: null,
    deniedAt: null,
  });
  mockDb.visitorPasses[mockDb.visitorPasses.indexOf(row)] = pass;
  return pass;
}

async function start(passId: string, bytes: Uint8Array = picture) {
  const body = await json(await call(`${passId}/photos/uploads`, await declared()), 201);
  const { fileId, upload } = VisitorPhotoUploadSchema.parse(body);
  const form = new FormData();
  form.append("file", new Blob([new Uint8Array(bytes)], { type: "image/jpeg" }));
  expect((await fetch(upload.url, { method: "POST", body: form })).status).toBe(204);
  return fileId;
}

const complete = (passId: string, fileId: string) =>
  call(`${passId}/photos/${fileId}/complete`, {});

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  server.resetHandlers();
  resetMockDb();
});
afterAll(() => server.close());

describe("M60 visitor photos and badge", () => {
  it("shows a photo only after it was checked, replaces it and removes it", async () => {
    const { id } = passIn("pre_registered");
    const bad = await start(id, new TextEncoder().encode("other bytes!"));
    await json(await complete(id, bad), 422);
    await json(await call(`${id}/photo`), 404);

    const first = await start(id);
    const pass = VisitorPassSchema.parse(await json(await complete(id, first)));
    expect(pass.photoFileId).toBe(first);
    await json(await complete(id, first));
    const link = FileLinkSchema.parse(await json(await call(`${id}/photo`)));
    const opened = await fetch(link.url);
    expect(new Uint8Array(await opened.arrayBuffer())).toEqual(picture);

    const second = await start(id);
    await json(await complete(id, second));
    expect((await fetch(link.url)).status).toBe(404);
    const cleared = VisitorPassSchema.parse(await json(await call(`${id}/photo/remove`, {})));
    expect(cleared.photoFileId).toBeNull();
    await json(await call(`${id}/photo/remove`, {}), 409);
  });

  it("takes no photo after the visit but still removes one", async () => {
    const { id } = passIn("checked_in");
    await json(await complete(id, await start(id)));
    const late = await start(id);
    await json(await call(`${id}/check-out`, {}));
    await json(await complete(id, late), 409);
    await json(await call(`${id}/photos/uploads`, await declared()), 409);
    await json(await call(`${id}/photo/remove`, {}));
  });

  it("refuses wrong files, missing rights and other institutions", async () => {
    const { id } = passIn("checked_in");
    const body = await declared();
    for (const wrong of [
      { ...body, contentType: "image/svg+xml" },
      { ...body, sizeBytes: 5 * 1024 * 1024 + 1 },
      { ...body, name: "me.jpg" },
    ]) {
      await json(await call(`${id}/photos/uploads`, wrong), 422);
    }
    await json(await complete(id, crypto.randomUUID()), 404);
    for (const path of ["photo", "badge"]) {
      await json(await call(`${id}/${path}`, undefined, TENANT.riverside, USER.rvHelen), 404);
      await json(await call(`${id}/${path}`, undefined, nb, USER.nbPatricia), 403);
    }
    await json(await call(`${id}/photo/remove`, {}, nb, USER.nbPatricia), 403);
  });

  it("gives a badge without phone, document or purpose, and only on site", async () => {
    const waiting = passIn("pre_registered");
    await json(await call(`${waiting.id}/badge`), 409);
    const pass = passIn("checked_in");
    const badge = VisitorBadgeSchema.parse(await json(await call(`${pass.id}/badge`)));
    expect(badge).toMatchObject({ visitorName: pass.visitorName, validUntil: pass.expectedTo });
    expect(JSON.stringify(badge)).not.toContain(pass.purpose);
  });
});
