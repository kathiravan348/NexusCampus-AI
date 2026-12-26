import { MyNumbersSchema, type MyNumbersInput } from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import { TENANT } from "../fixtures";
import { server } from "../node";

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  server.resetHandlers();
  resetMockDb();
});
afterAll(() => server.close());

const URL = "http://localhost/api/v1/me/numbers";
const userOf = (kind: string) => {
  const profiles = mockDb.roleProfiles.filter((row) => row.tenantId === TENANT.littleSteps);
  // Someone with this one kind of role only: a parent can work at the school too.
  const only = (person: string) => {
    const own = profiles.filter((row) => row.personId === person);
    return own.length > 0 && own.every((row) => row.kind === kind);
  };
  return mockDb.users.find((user) => only(user.personId))!.id;
};
const headers = (userId: string) => ({
  [MOCK_HEADER.tenant]: TENANT.littleSteps,
  [MOCK_HEADER.user]: userId,
  "Content-Type": "application/json",
});
const read = async (userId: string) =>
  MyNumbersSchema.parse(await (await fetch(URL, { headers: headers(userId) })).json());
const save = (userId: string, body: MyNumbersInput) =>
  fetch(URL, { method: "PUT", headers: headers(userId), body: JSON.stringify(body) });

describe("My numbers", () => {
  it("keeps the own order, only for that person, and makes the weekly summary", async () => {
    const [staff, other] = [userOf("staff"), userOf("guardian")];
    const offered = (await read(staff)).choices.map(({ code }) => code);
    expect(offered.length).toBeGreaterThan(1);
    const codes = [offered[1]!, offered[0]!];
    expect((await save(staff, { codes, weekly: true })).status).toBe(200);
    const mine = await read(staff);
    expect(mine.codes).toEqual(codes);
    expect(mine.week?.figures.map(({ code }) => code)).toEqual(
      mine.figures.map(({ code }) => code),
    );
    expect(new Date(`${mine.week!.startsOn}T00:00:00Z`).getUTCDay()).toBe(1);
    expect(await read(other)).toMatchObject({ codes: [], choices: [], week: null });
  });

  it("refuses a family, a figure that is not offered and a summary of nothing", async () => {
    const [staff, family] = [userOf("staff"), userOf("guardian")];
    expect((await save(family, { codes: [], weekly: false })).status).toBe(403);
    expect((await save(staff, { codes: ["childAttendance"], weekly: false })).status).toBe(400);
    expect((await save(staff, { codes: [], weekly: true })).status).toBe(400);
    expect(mockDb.homeViews).toHaveLength(0);
  });
});
