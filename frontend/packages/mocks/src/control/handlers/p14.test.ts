import { Trust } from "@nexus/contracts";
import { setupServer } from "msw/node";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { CONTROL_HEADER } from "../context";
import { controlDb, resetControlDb } from "../db";
import { STAFF } from "../fixtures";
import { CONTROL_API_BASE } from "../route";
import { controlHandlers } from "./index";

const server = setupServer(...controlHandlers);
beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  server.resetHandlers();
  resetControlDb();
});
afterAll(() => server.close());

const call = (method: string, path: string, body?: unknown, staff: string = STAFF.okafor) =>
  fetch(`http://localhost${CONTROL_API_BASE}/public-trust${path}`, {
    method,
    headers: { [CONTROL_HEADER.staff]: staff, "Content-Type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
const incident = {
  title: "Slow file storage",
  impact: "minor",
  componentCodes: ["file_storage"],
  message: "Files open slowly.",
};
const certificate = {
  standard: "gdpr",
  name: "GDPR assessment",
  issuer: "Demo Certification Body",
  status: "planned",
  validFrom: null,
  validUntil: null,
  reportAccess: "none",
};

describe("P14 public trust centre", () => {
  it("works out the overall state from the parts", async () => {
    const set = async (status: string, code = "mobile_sync") =>
      call("PATCH", `/components/${code}`, { status });
    expect(Trust.ServiceStatusSchema.parse(await (await set("operational")).json()).overall).toBe(
      "operational",
    );
    await set("major_outage", "api");
    expect(controlDb.publicStatus.overall).toBe("major_outage");
    expect((await set("operational", "unknown_part")).status).toBe(404);
    expect(
      (await call("PATCH", "/components/api", { status: "operational", overall: "operational" }))
        .status,
    ).toBe(400);
  });

  it("only adds updates, and closes a solved incident", async () => {
    const made = Trust.StatusIncidentSchema.parse(
      await (await call("POST", "/incidents", incident)).json(),
    );
    expect(made).toMatchObject({ status: "investigating", resolvedAt: null });
    const update = (status: string) =>
      call("POST", `/incidents/${made.id}/updates`, { status, message: "Next step." });
    expect((await update("resolved")).status).toBe(201);
    const row = controlDb.publicIncidents.find(({ id }) => id === made.id)!;
    expect(row.updates[0]).toEqual(made.updates[0]);
    expect(row.resolvedAt).toBe(row.updates[1]?.at);
    expect((await update("monitoring")).status).toBe(409);
    for (const wrong of [
      { componentCodes: ["unknown_part"] },
      { componentCodes: [] },
      { startedAt: "2026-01-01T00:00:00Z" },
    ]) {
      expect((await call("POST", "/incidents", { ...incident, ...wrong })).status).toBe(400);
    }
  });

  it("claims a certificate only with its dates, and never takes a file id", async () => {
    const made = await call("POST", "/certificates", certificate);
    expect(made.status).toBe(201);
    const { id } = Trust.CertificationSchema.parse(await made.json());
    const change = (body: object, target = id) =>
      call("PATCH", `/certificates/${target}`, { ...certificate, ...body });
    expect((await change({ status: "certified" })).status).toBe(400);
    const dates = { status: "certified", validFrom: "2026-12-01", validUntil: "2027-12-01" };
    expect((await change({ ...dates, reportAccess: "public" })).status).toBe(400);
    expect((await change({ ...dates, reportFileId: "fil-1" })).status).toBe(400);
    expect((await change(dates)).status).toBe(200);
    expect((await change(dates, "nothing")).status).toBe(404);

    const shared = controlDb.publicCertificates.find((row) => row.reportAccess === "public")!;
    expect((await change(dates, shared.id)).status).toBe(200);
    expect(controlDb.publicCertificates.find((row) => row.id === shared.id)?.reportFileId).toBe(
      null,
    );
  });

  it("is closed to staff without the right", async () => {
    const before = structuredClone(controlDb.publicStatus);
    for (const staff of [STAFF.sales, STAFF.morgan]) {
      expect((await call("GET", "/status", undefined, staff)).status).toBe(403);
      expect((await call("PATCH", "/components/api", { status: "degraded" }, staff)).status).toBe(
        403,
      );
      expect((await call("POST", "/incidents", incident, staff)).status).toBe(403);
      expect((await call("POST", "/certificates", certificate, staff)).status).toBe(403);
    }
    expect((await call("PATCH", "/components/api", { status: "degraded" }, "nobody")).status).toBe(
      401,
    );
    expect(controlDb.publicStatus).toEqual(before);
  });
});
