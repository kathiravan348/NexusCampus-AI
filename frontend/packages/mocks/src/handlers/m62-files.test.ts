import { WellbeingFileSchema, WellbeingFileUploadSchema } from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, expect, it } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import { TENANT, USER } from "../fixtures";
import { server } from "../node";

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  server.resetHandlers();
  resetMockDb();
});
afterAll(() => server.close());

function request(path: string, method: string, body?: unknown, user: string = USER.hmWeiLing) {
  return fetch(`http://localhost/api/v1${path}`, {
    method,
    headers: {
      [MOCK_HEADER.tenant]: TENANT.harmony,
      [MOCK_HEADER.user]: user,
      "Content-Type": "application/json",
      "Idempotency-Key": crypto.randomUUID(),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

it("requires verified PIA content and audits the signed fetch", async () => {
  const bytes = new TextEncoder().encode("Fictional PIA");
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  const sha256 = Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
  const input = { purpose: "pia", contentType: "application/pdf", sizeBytes: bytes.length, sha256 };
  const response = await request("/wellbeing-files/uploads", "POST", input);
  expect(response.status).toBe(201);
  const upload = WellbeingFileUploadSchema.parse(await response.json());
  const path = `/wellbeing-files/${upload.fileId}`;
  const setting = { enabled: true, piaFileId: upload.fileId };
  expect((await request("/risk-signal-setting", "PUT", setting)).status).toBe(422);
  expect((await request(path + "/file", "GET")).status).toBe(404);
  expect((await request(path + "/complete", "POST", {})).status).toBe(409);
  async function send(content: Blob) {
    const form = new FormData();
    for (const [key, value] of Object.entries(upload.upload.fields)) form.append(key, value);
    form.append("file", content);
    expect((await fetch(upload.upload.url, { method: "POST", body: form })).status).toBe(204);
  }
  await send(new Blob(["bad"], { type: "application/pdf" }));
  expect((await request(path + "/complete", "POST", {})).status).toBe(422);
  await send(new Blob([bytes], { type: "application/pdf" }));
  const complete = await request(path + "/complete", "POST", {});
  expect(complete.status).toBe(200);
  expect(WellbeingFileSchema.parse(await complete.json()).id).toBe(upload.fileId);
  expect((await request("/risk-signal-setting", "PUT", setting)).status).toBe(200);
  const link = await request(path + "/file", "GET");
  expect(link.status).toBe(200);
  expect(link.headers.get("Cache-Control")).toBe("no-store");
  const signed = await link.json();
  expect(await (await fetch(signed.url)).text()).toBe("Fictional PIA");
  expect(JSON.stringify(mockDb.auditEvents)).toContain("wellbeingFile");
  expect(JSON.stringify(mockDb.auditEvents)).not.toContain("Fictional PIA");
  expect((await request("/wellbeing-files/missing/file", "GET")).status).toBe(404);
});
