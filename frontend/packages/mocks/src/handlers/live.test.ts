import {
  InstitutionLaunchSchema,
  InstitutionReadinessSchema,
  type AcademicCalendar,
} from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import { INSTITUTION, TENANT, USER } from "../fixtures";
import { server } from "../node";

async function send(user: string, path: string, method = "GET", tenant: string = TENANT.riverside) {
  const answer = await fetch(`http://localhost/api/v1${path}`, {
    method,
    headers: { [MOCK_HEADER.tenant]: tenant, [MOCK_HEADER.user]: user },
    body: method === "POST" ? "{}" : null,
  });
  return { status: answer.status, data: await answer.json() };
}

const SCHOOL = INSTITUTION.riversideSchool;
const FAMILY = mockDb.users.find(
  (user) =>
    user.tenantId === TENANT.riverside &&
    mockDb.roleProfiles.some((r) => r.personId === user.personId && r.kind === "guardian") &&
    !mockDb.roleProfiles.some((r) => r.personId === user.personId && r.kind === "staff"),
)!.id;
const seen = async (user: string) =>
  Promise.all(
    ["/message-threads", "/notices", "/fee-invoices"].map(
      async (path) => (await send(user, path)).data.total as number,
    ),
  );

describe("setup and live (M01, NEX-792)", () => {
  beforeAll(() => server.listen());
  afterEach(() => resetMockDb());
  afterAll(() => server.close());

  it("shows families nothing until the institution goes live", async () => {
    const before = await seen(FAMILY);
    expect(Math.max(...before)).toBeGreaterThan(0);
    mockDb.liveAt[SCHOOL] = null;
    const staff = await seen(USER.rvHelen);
    expect(Math.min(...staff)).toBeGreaterThan(0);
    expect(await seen(FAMILY)).toEqual([0, 0, 0]);
    expect((await send(FAMILY, "/me/home")).data.learnerIds).toEqual([]);

    const live = await send(USER.rvHelen, `/institutions/${SCHOOL}/go-live`, "POST");
    const { liveAt } = InstitutionReadinessSchema.parse(live.data);
    expect(liveAt).not.toBeNull();
    expect(mockDb.auditEvents.at(-1)?.action).toBe("m01.institution.wentLive");
    const again = await send(USER.rvHelen, `/institutions/${SCHOOL}/go-live`, "POST");
    expect(again.data.liveAt).toBe(liveAt);
    expect(await seen(FAMILY)).toEqual(before);
  });

  it("refuses without the required parts, the right or the place", async () => {
    mockDb.liveAt[SCHOOL] = null;
    const calendars = mockDb.calendars as AcademicCalendar[];
    calendars.splice(0, calendars.length, ...calendars.filter((c) => c.institutionId !== SCHOOL));
    const refused = await send(USER.rvHelen, `/institutions/${SCHOOL}/go-live`, "POST");
    expect(refused.status).toBe(409);
    expect(refused.data.error.details[0].path).toBe("academicYear");
    const path = `/institutions/${SCHOOL}/readiness`;
    expect((await send(USER.rvAmira, path)).status).toBe(403);
    const other = `/institutions/${INSTITUTION.littleSteps}/readiness`;
    expect((await send(USER.rvHelen, other)).status).toBe(404);
  });
});

describe("launch sign-offs (M01, NEX-817)", () => {
  beforeAll(() => server.listen());
  afterEach(() => resetMockDb());
  afterAll(() => server.close());

  const put = async (user: string, step: string, signed: unknown) => {
    const answer = await fetch(`http://localhost/api/v1/institutions/${SCHOOL}/launch/${step}`, {
      method: "PUT",
      headers: { [MOCK_HEADER.tenant]: TENANT.riverside, [MOCK_HEADER.user]: user },
      body: JSON.stringify({ signed }),
    });
    return { status: answer.status, data: await answer.json() };
  };

  it("signs with a record, once, and refuses families, unknown steps and a missing record", async () => {
    const audits = mockDb.auditEvents.length;
    const signed = InstitutionLaunchSchema.parse(
      (await put(USER.rvHelen, "firstRollCall", true)).data,
    );
    expect(signed.steps[2]!.signedOn).not.toBeNull();
    await put(USER.rvHelen, "firstRollCall", true);
    expect(mockDb.auditEvents).toHaveLength(audits + 1);
    expect((await put(FAMILY, "training", true)).status).toBe(403);
    expect((await put(USER.rvHelen, "party", true)).status).toBe(400);
    expect((await put(USER.rvHelen, "training", "yes")).status).toBe(400);
    mockDb.feeInvoices = [];
    expect((await put(USER.rvHelen, "firstBilling", true)).status).toBe(409);
    expect((await send(USER.rvHelen, "/institutions/ins-ls/launch")).status).toBe(404);
  });
});
