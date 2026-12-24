import { StructureResultSchema, type ProgramInput, type SubjectInput } from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import { INSTITUTION, PROGRAM, TENANT, USER, YEAR_LEVEL } from "../fixtures";
import { server } from "../node";

const program: ProgramInput = {
  institutionId: INSTITUTION.riversideSchool,
  code: "SIX",
  name: "Sixth form",
  kind: "school_stage",
  durationYears: 2,
  active: true,
  levels: [{ id: null, code: "Y12", name: "Year 12" }],
  removedLevelIds: [],
};
const subject: SubjectInput = {
  institutionId: INSTITUTION.riversideSchool,
  code: "DRA",
  name: "Drama",
  kind: "activity",
  credits: 1.5,
  active: true,
};

async function send(method: string, path: string, body: unknown, user: string = USER.rvHelen) {
  const answer = await fetch(`http://localhost/api/v1${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      [MOCK_HEADER.tenant]: TENANT.riverside,
      [MOCK_HEADER.user]: user,
    },
    body: JSON.stringify(body),
  });
  const data = await answer.json();
  return { status: answer.status, data, path: data.error?.details?.[0]?.path };
}

describe("M15 structure writes", () => {
  beforeAll(() => server.listen());
  afterEach(() => resetMockDb());
  afterAll(() => server.close());

  it("creates and changes programs and subjects, with field names only in the audit", async () => {
    const made = await send("POST", "/programs", program);
    expect(made.status).toBe(201);
    const event = mockDb.auditEvents.find((row) => row.targetId === made.data.id)!;
    expect(event.action).toBe("m15.program.created");
    expect(JSON.stringify(event)).not.toContain("Sixth form");
    const renamed = await send("PUT", `/programs/${made.data.id}`, {
      ...program,
      code: "six",
      levels: [],
      removedLevelIds: mockDb.yearLevels
        .filter((row) => row.programId === made.data.id)
        .map((row) => row.id),
    });
    expect([renamed.status, renamed.data.code]).toEqual([200, "six"]);
    expect(mockDb.yearLevels.some((row) => row.programId === made.data.id)).toBe(false);

    const added = await send("POST", "/subjects", subject);
    expect([added.status, added.data.credits]).toEqual([201, 1.5]);
    expect((await send("POST", "/subjects", { ...subject, code: "dra" })).path).toBe("code");
    expect((await send("PUT", `/subjects/${added.data.id}`, subject)).status).toBe(200);
  });

  it("refuses the same bodies as the API", async () => {
    const level = { id: YEAR_LEVEL.lsSeedlings, code: "A", name: "A" };
    const own = `/programs/${PROGRAM.riverside}`;
    const known = mockDb.yearLevels
      .filter((row) => row.programId === PROGRAM.riverside)
      .map((row) => row.id);
    for (const [method, path, body, status, where] of [
      ["POST", "/programs", { ...program, code: "_x" }, 400, "code"],
      ["POST", "/programs", { ...program, levels: [level] }, 400, "levels.0.id"],
      ["POST", "/programs", { ...program, institutionId: "ins-x" }, 400, "institutionId"],
      ["PUT", own, { ...program, institutionId: "ins-x" }, 400, "institutionId"],
      ["PUT", own, { ...program, levels: [] }, 409, "removedLevelIds"],
      ["PUT", own, { ...program, levels: [], removedLevelIds: known }, 409, "levels"],
      ["PUT", `/programs/${PROGRAM.littleSteps}`, program, 404, undefined],
      [
        "POST",
        "/academic-structure",
        { institutionId: program.institutionId, programs: [], subjects: [] },
        400,
        "programs",
      ],
    ] as const) {
      const answer = await send(method, path, body);
      expect([answer.status, answer.path]).toEqual([status, where]);
    }
    expect((await send("POST", "/programs", {}, USER.rvTom)).status).toBe(403);
  });

  it("adds a whole structure or nothing", async () => {
    const body = {
      institutionId: program.institutionId,
      programs: [
        {
          code: "SIX",
          name: "Sixth form",
          kind: "school_stage",
          durationYears: 2,
          levels: [{ code: "Y12", name: "Year 12" }],
        },
      ],
      subjects: [{ code: "DRA", name: "Drama", kind: "activity", credits: 1.5 }],
    };
    const made = await send("POST", "/academic-structure", body);
    expect(made.status).toBe(201);
    expect(StructureResultSchema.parse(made.data).subjects[0]?.code).toBe("DRA");
    const total = mockDb.programs.length;
    const again = await send("POST", "/academic-structure", {
      ...body,
      programs: [{ ...body.programs[0]!, code: "SEVEN" }],
    });
    expect([again.status, again.path]).toEqual([409, "subjects.0.code"]);
    expect(mockDb.programs).toHaveLength(total);
  });
});
