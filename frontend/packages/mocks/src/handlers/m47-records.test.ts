import {
  PositionSchema,
  StaffEmploymentSchema,
  StaffMemberSchema,
  pageSchema,
  type PositionInput,
  type StaffRecordInput,
} from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import {
  CAMPUS,
  INSTITUTION,
  POSITION as P,
  STAFF_EMPLOYMENT as E,
  TENANT,
  USER,
} from "../fixtures";
import { server } from "../node";

async function send(
  method: string,
  path: string,
  body?: unknown,
  user: string = USER.rvHelen,
  key: string | null = globalThis.crypto.randomUUID(),
) {
  const answer = await fetch(`http://localhost/api/v1${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      [MOCK_HEADER.tenant]: TENANT.riverside,
      [MOCK_HEADER.user]: user,
      ...(key === null ? {} : { "Idempotency-Key": key }),
    },
    body: body === undefined ? null : JSON.stringify(body),
  });
  const data = await answer.json();
  return { status: answer.status, data, path: data.error?.details?.[0]?.path };
}

const recordOf = (id: string) => mockDb.staffEmployments.find((row) => row.id === id)!;
const positionOf = (id: string) => mockDb.positions.find((row) => row.id === id)!;
const position: PositionInput = {
  institutionId: INSTITUTION.riversideSchool,
  campusId: null,
  code: "RV-LIB",
  title: "Librarian",
  department: "Library",
  employmentType: "permanent",
  headcount: 1,
};

/** Tom's record, taken away and given back as an input. */
function tomsRecord(): StaffRecordInput {
  const index = mockDb.staffEmployments.findIndex((row) => row.id === E.rvTom);
  const [row] = mockDb.staffEmployments.splice(index, 1);
  return {
    staffProfileId: row!.staffProfileId,
    status: "active",
    positionId: row!.positionId,
    employeeNumber: "RV-050",
    employmentType: "permanent",
    startDate: "2026-09-01",
    endDate: null,
    probationEndsOn: null,
    lineManagerStaffProfileId: null,
  };
}

function updateOf(id: string) {
  const row = recordOf(id);
  return {
    campusId: mockDb.roleProfiles.find((p) => p.id === row.staffProfileId)!.campusId,
    positionId: row.positionId,
    employeeNumber: row.employeeNumber,
    employmentType: row.employmentType,
    startDate: row.startDate,
    endDate: row.endDate,
    probationEndsOn: row.probationEndsOn,
    lineManagerStaffProfileId: row.lineManagerStaffProfileId,
  };
}

describe("M47 staff records and positions", () => {
  beforeAll(() => server.listen());
  afterEach(() => resetMockDb());
  afterAll(() => server.close());

  it("lists staff with names, and only for the HR read right", async () => {
    const list = await send("GET", "/staff-members");
    const page = pageSchema(StaffMemberSchema).parse(list.data);
    expect(page.items.map((row) => row.name)).toContain("Thomas Walsh");
    expect(page.items).toHaveLength(
      mockDb.roleProfiles.filter((p) => p.tenantId === TENANT.riverside && p.kind === "staff")
        .length,
    );
    expect((await send("GET", "/staff-members", undefined, USER.rvTom)).status).toBe(403);
  });

  it("creates a record once per key and counts the position", async () => {
    const input = tomsRecord();
    const made = await send("POST", "/staff-employments", input, USER.rvHelen, "same");
    const again = await send("POST", "/staff-employments", input, USER.rvHelen, "same");
    expect([made.status, again.status]).toEqual([201, 201]);
    expect(StaffEmploymentSchema.parse(made.data)).toEqual(again.data);
    expect(positionOf(P.rvTeacher).filledCount).toBe(2);
    expect((await send("POST", "/staff-employments", input)).path).toBe("staffProfileId");
  });

  it("refuses the same bodies as the API", async () => {
    const input = tomsRecord();
    for (const [body, status, where] of [
      [{ employeeNumber: "rv 1" }, 422, "employeeNumber"],
      [{ employeeNumber: "RV-001" }, 409, "employeeNumber"],
      [{ endDate: "2026-08-31" }, 422, "endDate"],
      [{ probationEndsOn: "2026-08-31" }, 422, "probationEndsOn"],
      [{ status: "left" }, 422, "status"],
      [{ staffProfileId: recordOf(E.lsArjun).staffProfileId }, 422, "staffProfileId"],
      [{ positionId: P.lsEducator }, 422, "positionId"],
      [{ positionId: P.rvLabTech }, 409, "positionId"],
    ] as const) {
      const answer = await send("POST", "/staff-employments", { ...input, ...body });
      expect([answer.status, answer.path]).toEqual([status, where]);
    }
    const loop = {
      ...updateOf(E.rvHelen),
      lineManagerStaffProfileId: recordOf(E.rvAmira).staffProfileId,
    };
    expect(await send("PUT", `/staff-employments/${E.rvHelen}`, loop)).toMatchObject({
      status: 422,
      path: "lineManagerStaffProfileId",
    });
    expect((await send("PUT", `/staff-employments/${E.lsArjun}`, loop)).status).toBe(404);
    expect((await send("POST", "/staff-employments", input, USER.rvHelen, null)).status).toBe(400);
    expect((await send("POST", "/staff-employments", input, USER.rvTom)).status).toBe(403);
  });

  it("moves a person, frees the old position and ends the staff profile on leaving", async () => {
    const path = `/staff-employments/${E.rvTom}`;
    const profileId = recordOf(E.rvTom).staffProfileId;
    const profile = () => mockDb.roleProfiles.find((row) => row.id === profileId)!;
    const input = { ...updateOf(E.rvTom), campusId: CAMPUS.riversideSouth, positionId: null };
    expect((await send("PUT", path, { ...input, campusId: CAMPUS.littleSteps })).path).toBe(
      "campusId",
    );
    expect((await send("PUT", path, input)).status).toBe(200);
    expect(profile().campusId).toBe(CAMPUS.riversideSouth);
    expect(positionOf(P.rvTeacher).filledCount).toBe(1);

    const left = { status: "left", leftReason: "resigned", endDate: "2026-12-20" };
    expect((await send("POST", `${path}/status`, left)).status).toBe(200);
    expect(profile().effectiveTo).toBe("2026-12-20");
    expect((await send("PUT", path, input)).status).toBe(409);
  });

  it("creates and changes positions", async () => {
    const made = await send("POST", "/positions", position);
    expect(made.status).toBe(201);
    expect(PositionSchema.parse(made.data)).toMatchObject({ status: "open", filledCount: 0 });
    expect((await send("POST", "/positions", { ...position, code: "rv-lib" })).path).toBe("code");
    const teacher = { ...position, code: "RV-TCH" };
    for (const [id, body, status, where] of [
      [P.rvTeacher, teacher, 409, "headcount"],
      [P.rvTeacher, { ...teacher, institutionId: "ins-x" }, 422, "institutionId"],
      [P.rvTeacher, { ...teacher, campusId: CAMPUS.littleSteps }, 422, "campusId"],
      [P.rvPrincipal, position, 409, undefined],
      [P.lsEducator, position, 404, undefined],
    ] as const) {
      const answer = await send("PUT", `/positions/${id}`, body);
      expect([answer.status, answer.path]).toEqual([status, where]);
    }
    expect(
      (await send("PUT", `/positions/${P.rvTeacher}`, { ...teacher, headcount: 4 })).status,
    ).toBe(200);
  });
});
