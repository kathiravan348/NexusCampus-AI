import { ExtensionInstallSchema } from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import { TENANT, USER } from "../fixtures";
import { MKT_EXTENSION, MKT_INSTALL, MKT_VERSION } from "../fixtures/ids-stage7-marketplace";
import { server } from "../node";

const rv = TENANT.riverside;
const send = (path: string, body: unknown = {}) =>
  fetch(`http://localhost/api/v1/extension-installs${path}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      [MOCK_HEADER.tenant]: rv,
      [MOCK_HEADER.user]: USER.rvHelen,
      "Idempotency-Key": crypto.randomUUID(),
    },
    body: JSON.stringify(body),
  });
const status = async (path: string, body?: unknown) => (await send(path, body)).status;
const ask = (versionId: string) => status("", { versionId });
const approve = (id: string, ...grantedPermissions: string[]) =>
  status(`/${id}/approve`, { grantedPermissions });
const install = (id: string) => mockDb.extensionInstalls.find((row) => row.id === id)!;
const withdraw = (id: string) => {
  mockDb.marketplaceExtensions.find((row) => row.id === id)!.status = "withdrawn";
};
const drop = (code: string) => {
  for (const role of mockDb.roles) {
    role.permissions = role.permissions.filter((held) => held !== code);
  }
};
const asked = MKT_INSTALL.rvRequested;
const READ = "m01.institution.read";

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  server.resetHandlers();
  resetMockDb();
});
afterAll(() => server.close());

describe("M76 asking for an extension", () => {
  it("opens one request, whose details are the server's", async () => {
    const made = await send("", { versionId: MKT_VERSION.theme });
    expect(made.status).toBe(201);
    expect(ExtensionInstallSchema.parse(await made.json())).toMatchObject({
      tenantId: rv,
      status: "requested",
      grantedPermissions: [],
    });
    expect(await ask(MKT_VERSION.theme)).toBe(409);
    expect(await status("", { versionId: MKT_VERSION.language, status: "approved" })).toBe(422);
  });

  it("answers the same for an unreviewed, withdrawn and unknown version", async () => {
    const ids = [MKT_VERSION.timetableUpdate, MKT_VERSION.withdrawn, "mev-nobody"];
    expect(await Promise.all(ids.map(ask))).toEqual([404, 404, 404]);
  });
});

describe("M76 approving", () => {
  it("gives only rights that were declared and that the approver holds", async () => {
    expect(await approve(asked, "m02.user.read")).toBe(400);
    expect(await approve(asked, READ, READ)).toBe(422);
    drop(READ);
    expect(await approve(asked, READ)).toBe(400);
    expect(install(asked).status).toBe("requested");
    expect(await approve(asked)).toBe(200);
    expect(install(asked).grantedPermissions).toEqual([]);
    expect(await approve(asked)).toBe(409);
  });

  it("is refused once the extension is no longer offered, and so is installing", async () => {
    const before = structuredClone(mockDb.marketplaceExtensions);
    withdraw(MKT_EXTENSION.library);
    expect(await approve(asked)).toBe(409);
    mockDb.marketplaceExtensions = before;
    expect(await approve(asked, READ)).toBe(200);
    withdraw(MKT_EXTENSION.library);
    expect(await status(`/${asked}/install`)).toBe(409);
  });

  it("can be taken back until it is installed", async () => {
    expect(await status(`/${asked}/reject`, { reason: " " })).toBe(422);
    expect(await approve(asked, READ)).toBe(200);
    expect(await status(`/${asked}/reject`, { reason: "Not needed" })).toBe(200);
    expect(install(asked)).toMatchObject({ grantedPermissions: [], approvedAt: null });
    expect(await status(`/${asked}/install`)).toBe(409);
    expect(await status(`/${MKT_INSTALL.rvInstalled}/reject`, { reason: "Late" })).toBe(409);
  });
});

describe("M76 installing and removing", () => {
  it("installs only what was approved, and removes even a withdrawn extension", async () => {
    expect(await status(`/${asked}/install`)).toBe(409);
    expect(await status(`/${asked}/remove`)).toBe(409);
    withdraw(MKT_EXTENSION.timetable);
    expect(await status(`/${MKT_INSTALL.rvInstalled}/remove`)).toBe(200);
    expect(install(MKT_INSTALL.rvInstalled).grantedPermissions).toEqual([]);
    expect(await approve(asked, READ)).toBe(200);
    expect(await status(`/${asked}/install`)).toBe(200);
    expect(install(asked)).toMatchObject({ status: "installed", grantedPermissions: [READ] });
  });
});

describe("M76 access", () => {
  const steps = (id: string) =>
    Promise.all([
      approve(id),
      status(`/${id}/reject`, { reason: "No" }),
      status(`/${id}/install`),
      status(`/${id}/remove`),
    ]);

  it("hides another institution's installs", async () => {
    expect(await steps(MKT_INSTALL.nb)).toEqual([404, 404, 404, 404]);
  });

  it("keeps approving and installing apart", async () => {
    drop("m76.extensions.approve");
    expect(await steps(asked)).toEqual([403, 403, 409, 409]);
    resetMockDb();
    drop("m76.extensions.install");
    expect((await steps(asked)).slice(2)).toEqual([403, 403]);
    expect(await ask(MKT_VERSION.theme)).toBe(403);
  });
});
