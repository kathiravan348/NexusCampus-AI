import {
  ApiErrorSchema,
  GateLogEntrySchema,
  GateRestrictionSchema,
  VisitorPassSchema,
  type GateLogEntryInput,
  type VisitorPassCreateInput,
} from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import { CAMPUS, GATE, GATE_LOG, LEARNER, TENANT, USER, VISITOR_PASS } from "../fixtures";
import { server } from "../node";
import type { Parser } from "./route";

const passes = "/visitor-passes";
const log = "/gate-log";
const restrictions = "/gate-restrictions";
const passInput: VisitorPassCreateInput = {
  campusId: CAMPUS.northbridge,
  visitorName: "NEX-565 Test Guest",
  visitorPhone: "+919800001234",
  organisation: null,
  kind: "guest",
  purpose: "Campus tour",
  hostStaffProfileId: null,
  expectedFrom: "2026-12-18T04:00:00Z",
  expectedTo: "2026-12-18T10:00:00Z",
};
const checkIn = { idDocumentKind: "passport", idDocumentLast4: "4K2P", badgeNumber: "V-42" };
const restriction = {
  kind: "deny_entry",
  subjectName: "NEX-565 Restricted Visitor",
  learnerId: null,
  note: "Registration was withdrawn",
  activeFrom: "2026-12-17",
  activeTo: null,
};

function gateInput(): GateLogEntryInput {
  return {
    clientId: globalThis.crypto.randomUUID(),
    campusId: CAMPUS.northbridge,
    gateId: GATE.northbridge,
    at: new Date().toISOString(),
    direction: "in",
    subjectKind: "vehicle",
    subjectRefId: null,
    vehiclePlate: "TN 09 AB 1234",
    method: "manual",
    correctsEntryId: null,
    deviceId: "demo-gate-device",
  };
}

function post(
  path: string,
  body?: unknown,
  {
    tenantId = TENANT.northbridge,
    userId = USER.nbRobert,
    key = globalThis.crypto.randomUUID() as string,
  }: { tenantId?: string; userId?: string; key?: string | null } = {},
) {
  return fetch(`http://localhost/api/v1${path}`, {
    method: "POST",
    headers: {
      [MOCK_HEADER.tenant]: tenantId,
      [MOCK_HEADER.user]: userId,
      "Content-Type": "application/json",
      ...(key ? { "Idempotency-Key": key } : {}),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

async function read<T>(response: Response, status: number, schema: Parser<T>): Promise<T> {
  expect(response.status).toBe(status);
  return schema.parse(await response.json());
}

async function expectField(response: Response, path: string) {
  const { error } = await read(response, 422, ApiErrorSchema);
  expect(error.details).toContainEqual({ path, message: "Invalid field" });
}

const createPass = () => post(passes, passInput).then((r) => read(r, 201, VisitorPassSchema));

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  server.resetHandlers();
  resetMockDb();
});
afterAll(() => server.close());

describe("M60 write handlers", () => {
  it("moves a visitor through pre-registration, check-in and check-out", async () => {
    const row = await createPass();
    expect(row).toMatchObject({ status: "pre_registered", tenantId: TENANT.northbridge });
    const path = `${passes}/${row.id}`;
    const tooLong = await post(`${path}/check-in`, { ...checkIn, idDocumentLast4: "4K2P9" });
    const invalid = await read(tooLong, 422, ApiErrorSchema);
    expect(invalid.error.details?.map((detail) => detail.path)).toContain("idDocumentLast4");
    expect(JSON.stringify(invalid)).not.toContain("4K2P9");
    const key = "single-check-in";
    const inside = await read(
      await post(`${path}/check-in`, checkIn, { key }),
      200,
      VisitorPassSchema,
    );
    expect(inside).toMatchObject({
      ...checkIn,
      status: "checked_in",
      checkedInAt: expect.any(String),
    });
    const outside = await read(await post(`${path}/check-out`), 200, VisitorPassSchema);
    expect(outside).toMatchObject({ status: "checked_out", checkedOutAt: expect.any(String) });
    expect(
      await read(await post(`${path}/check-in`, checkIn, { key }), 200, VisitorPassSchema),
    ).toEqual(inside);
    expect((await post(`${path}/check-out`)).status).toBe(409);
    expect(mockDb.visitorPasses.find((pass) => pass.id === row.id)).toEqual(outside);
  });

  it("denies or cancels an unused pass and requires a valid window and idempotency key", async () => {
    const key = "reuse-create";
    const first = await read(await post(passes, passInput, { key }), 201, VisitorPassSchema);
    expect(await read(await post(passes, passInput, { key }), 201, VisitorPassSchema)).toEqual(
      first,
    );
    expect(
      mockDb.visitorPasses.filter((pass) => pass.visitorName === passInput.visitorName),
    ).toHaveLength(1);
    const second = await createPass();
    const denied = await read(
      await post(`${passes}/${first.id}/deny`, { reason: "  No appointment  " }, { key }),
      200,
      VisitorPassSchema,
    );
    expect(denied).toMatchObject({ status: "denied", deniedReason: "No appointment" });
    const cancelled = await read(
      await post(`${passes}/${second.id}/cancel`),
      200,
      VisitorPassSchema,
    );
    expect(cancelled.status).toBe("cancelled");
    await expectField(
      await post(passes, { ...passInput, expectedTo: "2026-12-25T04:00:01Z" }),
      "expectedTo",
    );
    await expectField(
      await post(passes, { ...passInput, campusId: CAMPUS.riversideNorth }),
      "campusId",
    );
    expect((await post(passes, passInput, { key: null })).status).toBe(400);
  });

  it("deduplicates gate replay and appends just one correction per entry", async () => {
    const body = gateInput();
    await expectField(await post(log, { ...body, vehiclePlate: null }), "vehiclePlate");
    await expectField(
      await post(log, { ...body, at: new Date(Date.now() + 360_000).toISOString() }),
      "at",
    );
    const entry = await read(await post(log, body), 201, GateLogEntrySchema);
    expect(await read(await post(log, body), 200, GateLogEntrySchema)).toEqual(entry);
    expect(mockDb.gateLogEntries.filter((row) => row.clientId === body.clientId)).toHaveLength(1);
    await expectField(
      await post(log, { ...gateInput(), correctsEntryId: GATE_LOG.rvContractorIn }),
      "correctsEntryId",
    );
    const correction = { ...gateInput(), direction: "out", correctsEntryId: entry.id };
    const corrected = await read(await post(log, correction), 201, GateLogEntrySchema);
    expect(corrected.correctsEntryId).toBe(entry.id);
    expect(await read(await post(log, correction), 200, GateLogEntrySchema)).toEqual(corrected);
    expect(
      (await post(log, { ...correction, clientId: globalThis.crypto.randomUUID() })).status,
    ).toBe(409);
    expect(mockDb.gateLogEntries.find((row) => row.id === entry.id)).toEqual(entry);
    const otherStaff = mockDb.roleProfiles.find(
      (row) =>
        row.tenantId === TENANT.northbridge &&
        row.kind === "staff" &&
        row.id !== entry.recordedByStaffProfileId,
    );
    expect(otherStaff).toBeDefined();
    const index = mockDb.gateLogEntries.findIndex((row) => row.id === entry.id);
    mockDb.gateLogEntries[index] = { ...entry, recordedByStaffProfileId: otherStaff!.id };
    expect((await post(log, body)).status).toBe(409);
  });

  it("checks tenant and subject kind of linked records before recording gate movements", async () => {
    await expectField(
      await post(log, {
        ...gateInput(),
        subjectKind: "visitor",
        vehiclePlate: null,
        subjectRefId: VISITOR_PASS.rvContractor,
      }),
      "subjectRefId",
    );
    const pass = await createPass();
    await expectField(
      await post(log, {
        ...gateInput(),
        subjectKind: "staff",
        vehiclePlate: null,
        subjectRefId: pass.id,
      }),
      "subjectRefId",
    );
    const recorded = await read(
      await post(log, {
        ...gateInput(),
        subjectKind: "visitor",
        vehiclePlate: null,
        subjectRefId: pass.id,
      }),
      201,
      GateLogEntrySchema,
    );
    expect(recorded.subjectRefId).toBe(pass.id);
  });

  it("creates and ends restrictions with tenant and date checks", async () => {
    await expectField(
      await post(restrictions, {
        ...restriction,
        kind: "custody_limit",
        learnerId: LEARNER.rvElla,
      }),
      "learnerId",
    );
    const row = await read(await post(restrictions, restriction), 201, GateRestrictionSchema);
    const end = `${restrictions}/${row.id}/end`;
    await expectField(await post(end, { activeTo: "2026-12-16" }), "activeTo");
    expect(
      await read(await post(end, { activeTo: "2026-12-17" }), 200, GateRestrictionSchema),
    ).toEqual({ ...row, activeTo: "2026-12-17" });
    expect((await post(end, { activeTo: "2026-12-17" })).status).toBe(409);
    const scheduled = await read(
      await post(restrictions, { ...restriction, activeTo: "2099-12-31" }),
      201,
      GateRestrictionSchema,
    );
    expect(
      (await post(`${restrictions}/${scheduled.id}/end`, { activeTo: "2026-12-17" })).status,
    ).toBe(200);
  });

  it.each([USER.rvTom, USER.rvGrace, USER.rvHelen])(
    "denies every write without write access (%s)",
    async (userId) => {
      const disabled = userId === USER.rvHelen;
      if (disabled) {
        mockDb.entitlements = mockDb.entitlements.filter(
          (row) => row.tenantId !== TENANT.riverside || row.moduleId !== "M60",
        );
      }
      const pass = `${passes}/${VISITOR_PASS.rvContractor}`;
      for (const path of [
        passes,
        `${pass}/check-in`,
        `${pass}/check-out`,
        `${pass}/deny`,
        `${pass}/cancel`,
        log,
        restrictions,
        `${restrictions}/r/end`,
      ]) {
        const result = await read(
          await post(path, {}, { tenantId: TENANT.riverside, userId }),
          403,
          ApiErrorSchema,
        );
        expect(result.error.code).toBe(disabled ? "module_disabled" : "forbidden");
      }
    },
  );

  it("returns a generic 404 for another tenant's pass", async () => {
    const row = await createPass();
    const result = await read(
      await post(
        `${passes}/${row.id}/deny`,
        { reason: "Private reason" },
        {
          tenantId: TENANT.riverside,
          userId: USER.rvHelen,
        },
      ),
      404,
      ApiErrorSchema,
    );
    expect(result.error.code).toBe("not_found");
    for (const value of [row.visitorName, row.visitorPhone, "Private reason"]) {
      expect(JSON.stringify(result)).not.toContain(value);
    }
  });
});
