import {
  AllocationSuggestionSchema,
  ApiErrorSchema,
  BedAllocationSchema,
  HostelBlockSchema,
  HostelRoomSchema,
  MessSubscriptionSchema,
  OutPassSchema,
  RollCallMarkSchema,
  RollCallSchema,
  pageSchema,
} from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { MOCK_HEADER, ofTenant } from "../context";
import { mockDb, resetMockDb } from "../db";
import { CAMPUS, LEARNER, TENANT, USER, roleId } from "../fixtures";
import {
  ALLOCATION_SUGGESTION,
  BED_ALLOCATION,
  HOSTEL_BLOCK,
  HOSTEL_ROOM,
  MESS_SUBSCRIPTION,
  OUT_PASS,
  ROLL_CALL,
  ROLL_CALL_MARK,
} from "../fixtures/ids-stage6-hostel";
import { server } from "../node";
import type { Parser } from "./route";

const rv = TENANT.riverside;
const nb = TENANT.northbridge;
const BlockPage = pageSchema(HostelBlockSchema);
const RoomPage = pageSchema(HostelRoomSchema);
const AllocationPage = pageSchema(BedAllocationSchema);
const CallPage = pageSchema(RollCallSchema);
const MarkPage = pageSchema(RollCallMarkSchema);
const PassPage = pageSchema(OutPassSchema);
const MessPage = pageSchema(MessSubscriptionSchema);
const SuggestionPage = pageSchema(AllocationSuggestionSchema);
const { rv: block } = HOSTEL_BLOCK;
const { rv: room } = HOSTEL_ROOM;
const { rv: bed } = BED_ALLOCATION;
const { rv: mess } = MESS_SUBSCRIPTION;
const { rv: suggestion } = ALLOCATION_SUGGESTION;

const marks = (id: string) => `/roll-calls/${id}/marks`;
function get(path: string, userId: string = USER.rvHelen, tenantId: string = rv) {
  return fetch(`http://localhost/api/v1${path}`, {
    headers: { [MOCK_HEADER.tenant]: tenantId, [MOCK_HEADER.user]: userId },
  });
}

function enableHostel(tenantId: string) {
  mockDb.entitlements.push({
    tenantId,
    moduleId: "M53",
    enabled: true,
    source: "plan",
    expiresAt: null,
  });
}

async function read<T>(response: Promise<Response>, schema: Parser<{ items: T[] }>) {
  const result = await response;
  expect(result.status, result.url).toBe(200);
  return schema.parse(await result.json()).items;
}

const readIds = async (response: Promise<Response>, schema: Parser<{ items: { id: string }[] }>) =>
  (await read(response, schema)).map((row) => row.id);

async function expectError(
  response: Promise<Response>,
  status: number,
  code: string,
  filter?: string,
) {
  const result = await response;
  expect(result.status, result.url).toBe(status);
  const { error } = ApiErrorSchema.parse(await result.json());
  expect(error.code).toBe(code);
  if (filter) {
    expect(error.message).toBe("The request is not valid.");
    expect(error.details).toEqual([{ path: filter, message: "Invalid filter value" }]);
  }
}

function grantTeacher(userId: string, permissions: string[]) {
  const teacher = mockDb.roles.find((row) => row.id === roleId(rv, "teacher"))!;
  const assignment = mockDb.roleAssignments.find(
    (row) => row.userId === userId && row.roleId === teacher.id,
  )!;
  const id = "role-test-hostel";
  mockDb.roles.push({ ...teacher, id, permissions });
  assignment.roleId = id;
}

function oliverUser() {
  const learner = mockDb.learners.find((row) => row.id === LEARNER.rvOliver)!;
  return mockDb.users.find((row) => row.tenantId === rv && row.personId === learner.personId)!.id;
}

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  server.resetHandlers();
  resetMockDb();
});
afterAll(() => server.close());

describe("M53 read handlers", () => {
  it.each([
    [rv, USER.rvHelen],
    [nb, USER.nbRobert],
  ])("serves all tenant rows in contract order to the admin of %s", async (tenant, admin) => {
    enableHostel(tenant);
    const load = <T>(path: string, schema: Parser<{ items: T[] }>) =>
      read(get(path, admin, tenant), schema);
    const rows = <T extends { tenantId: string }>(items: readonly T[]) => ofTenant(items, tenant);
    const [allocation] = rows(mockDb.bedAllocations).slice(-1);
    allocation!.fromDate = "2026-09-02";
    mockDb.rollCallMarks.reverse();
    mockDb.allocationSuggestions.reverse();
    expect(await load("/hostel-blocks", BlockPage)).toEqual(
      rows(mockDb.hostelBlocks).sort((a, b) => a.name.localeCompare(b.name)),
    );
    expect(await load("/hostel-rooms", RoomPage)).toEqual(
      rows(mockDb.hostelRooms).sort((a, b) => a.number.localeCompare(b.number)),
    );
    expect(await load("/bed-allocations", AllocationPage)).toEqual(
      rows(mockDb.bedAllocations).sort((a, b) => b.fromDate.localeCompare(a.fromDate)),
    );
    const calls = rows(mockDb.rollCalls).sort((a, b) => b.takenAt.localeCompare(a.takenAt));
    expect(await load("/roll-calls", CallPage)).toEqual(calls);
    for (const call of calls) {
      expect(await load(marks(call.id), MarkPage)).toEqual(
        rows(mockDb.rollCallMarks)
          .filter((row) => row.rollCallId === call.id)
          .sort((a, b) => a.at.localeCompare(b.at)),
      );
    }
    expect(await load("/out-passes", PassPage)).toEqual(
      rows(mockDb.outPasses).sort((a, b) => b.leaveAt.localeCompare(a.leaveAt)),
    );
    expect(await load("/mess-subscriptions", MessPage)).toEqual(rows(mockDb.messSubscriptions));
    expect(await load("/allocation-suggestions", SuggestionPage)).toEqual(
      rows(mockDb.allocationSuggestions).sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    );
  });

  it.each([
    [`/hostel-blocks?campusId=${CAMPUS.northbridge}`, BlockPage, []],
    [
      `/hostel-rooms?blockId=${block.main}`,
      RoomPage,
      [room.mainFirst, room.mainSecond, room.mainGround],
    ],
    [`/bed-allocations?roomId=${room.mainFirst}`, AllocationPage, [bed.second]],
    [`/bed-allocations?learnerId=${LEARNER.rvOliver}`, AllocationPage, [bed.first]],
    ["/bed-allocations?status=ended", AllocationPage, [bed.ended]],
    [`/roll-calls?blockId=${block.main}`, CallPage, [ROLL_CALL.rv.night]],
    ["/roll-calls?kind=other", CallPage, [ROLL_CALL.rv.other]],
    [`/out-passes?learnerId=${LEARNER.rvOliver}`, PassPage, [OUT_PASS.rv.approved]],
    ["/out-passes?status=requested", PassPage, [OUT_PASS.rv.requested]],
    [`/mess-subscriptions?blockId=${block.annex}`, MessPage, [mess.third]],
    [`/mess-subscriptions?learnerId=${LEARNER.rvOliver}`, MessPage, [mess.first]],
    [`/allocation-suggestions?blockId=${block.annex}`, SuggestionPage, [suggestion.accepted]],
    ["/allocation-suggestions?decision=pending", SuggestionPage, [suggestion.pending]],
  ] as const)("narrows the list with %s", async (path, schema, ids) => {
    enableHostel(rv);
    expect(await readIds(get(path), schema)).toEqual(ids);
  });

  it("filters roll calls by the tenant's day across UTC midnight", async () => {
    enableHostel(nb);
    const call = mockDb.rollCalls.find((row) => row.id === ROLL_CALL.nb.morning)!;
    call.takenAt = "2026-12-18T02:00:00Z";
    const load = (date: string) =>
      readIds(get(`/roll-calls?date=${date}`, USER.nbRobert, nb), CallPage);
    expect(await load("2026-12-17")).toEqual([call.id]);
    expect(await load("2026-12-18")).toEqual([]);
  });

  it("keeps inactive catalogue rows manager-only", async () => {
    enableHostel(rv);
    enableHostel(nb);
    const inactiveBlock = mockDb.hostelBlocks.find((row) => row.id === block.annex)!;
    const inactiveRoom = mockDb.hostelRooms.find((row) => row.id === room.annexSecond)!;
    inactiveBlock.active = inactiveRoom.active = false;
    const inactiveBlocks = get("/hostel-blocks?active=false", USER.nbRobert, nb);
    expect(await readIds(inactiveBlocks, BlockPage)).toEqual([HOSTEL_BLOCK.nb.annex]);
    expect(await readIds(get("/hostel-rooms?active=false", USER.nbRobert, nb), RoomPage)).toEqual([
      HOSTEL_ROOM.nb.annexSecond,
    ]);
    expect(await readIds(get("/hostel-blocks", USER.rvTom), BlockPage)).toEqual([block.main]);
    expect(await read(get("/hostel-rooms", USER.rvTom), RoomPage)).toHaveLength(5);
    expect(await readIds(get("/hostel-rooms?active=false", USER.rvTom), RoomPage)).toEqual([]);
  });

  it("limits a warden to their block and preserves each mark including corrections", async () => {
    enableHostel(rv);
    const user = mockDb.users.find((row) => row.id === USER.rvTom)!;
    const staff = mockDb.roleProfiles.find(
      (row) => row.personId === user.personId && row.kind === "staff" && row.status === "active",
    )!;
    const main = mockDb.hostelBlocks.find((row) => row.id === HOSTEL_BLOCK.rv.main)!;
    const annex = mockDb.hostelBlocks.find((row) => row.id === HOSTEL_BLOCK.rv.annex)!;
    annex.wardenStaffProfileIds = main.wardenStaffProfileIds.filter((id) => id !== staff.id);
    main.wardenStaffProfileIds = [staff.id];
    grantTeacher(user.id, ["m53.hostel.read", "m53.rollcall.record"]);
    const warden = (path: string) => get(path, user.id);
    const allocations = await readIds(warden("/bed-allocations"), AllocationPage);
    expect(allocations).toEqual([bed.first, bed.second, bed.ended]);
    expect(await readIds(warden("/roll-calls"), CallPage)).toEqual([ROLL_CALL.rv.night]);
    expect(await readIds(warden(marks(ROLL_CALL.rv.night)), MarkPage)).toEqual([
      ROLL_CALL_MARK.rv.absent,
      ROLL_CALL_MARK.rv.onLeave,
      ROLL_CALL_MARK.rv.correction,
    ]);
    await expectError(warden(marks(ROLL_CALL.rv.other)), 404, "not_found");
    const ended = mockDb.bedAllocations.find((row) => row.id === BED_ALLOCATION.rv.ended)!;
    const pass = mockDb.outPasses.find((row) => row.id === OUT_PASS.rv.requested)!;
    mockDb.outPasses.push({ ...pass, id: "m53op-rv-test-ended", learnerId: ended.learnerId });
    expect(await readIds(warden("/out-passes"), PassPage)).toEqual([
      OUT_PASS.rv.approved,
      OUT_PASS.rv.returned,
    ]);
    expect(await readIds(warden("/mess-subscriptions"), MessPage)).toEqual([
      mess.first,
      mess.second,
    ]);
    await expectError(warden("/allocation-suggestions"), 403, "forbidden");

    staff.effectiveTo = "2000-01-01";
    expect(await readIds(warden("/roll-calls"), CallPage)).toEqual([]);
    await expectError(warden(marks(ROLL_CALL.rv.night)), 404, "not_found");
  });

  it("keeps an unassigned teacher out of scoped rows and suggestions", async () => {
    enableHostel(rv);
    const user = mockDb.users.find((row) => row.id === USER.rvTom)!;
    const profileIds = new Set(
      mockDb.roleProfiles.filter((row) => row.personId === user.personId).map((row) => row.id),
    );
    for (const row of ofTenant(mockDb.hostelBlocks, rv)) {
      row.wardenStaffProfileIds = row.wardenStaffProfileIds.filter((id) => !profileIds.has(id));
    }
    expect(await readIds(get("/bed-allocations", user.id), AllocationPage)).toEqual([]);
    expect(await readIds(get("/roll-calls", user.id), CallPage)).toEqual([]);
    await expectError(get("/allocation-suggestions", user.id), 403, "forbidden");
  });

  it("gives out-pass approvers tenant scope for passes only", async () => {
    enableHostel(rv);
    grantTeacher(USER.rvTom, ["m53.outpass.approve"]);
    expect(await read(get("/out-passes", USER.rvTom), PassPage)).toHaveLength(3);
    expect(await read(get("/mess-subscriptions", USER.rvTom), MessPage)).toEqual([]);
  });

  it("limits learner and guardian rows to the linked learner", async () => {
    enableHostel(rv);
    const learner = oliverUser();
    expect(await readIds(get("/bed-allocations", learner), AllocationPage)).toEqual([bed.first]);
    for (const [user, passIds, subscriptionIds] of [
      [learner, [OUT_PASS.rv.approved], [mess.first]],
      [USER.rvGrace, [OUT_PASS.rv.approved, OUT_PASS.rv.returned], [mess.first, mess.second]],
    ] as const) {
      expect(await readIds(get("/out-passes", user), PassPage)).toEqual(passIds);
      expect(await readIds(get("/mess-subscriptions", user), MessPage)).toEqual(subscriptionIds);
      const otherPasses = get(`/out-passes?learnerId=${LEARNER.rvLeo}`, user);
      expect(await read(otherPasses, PassPage)).toEqual([]);
      await expectError(get("/allocation-suggestions", user), 403, "forbidden");
    }
    for (const path of ["/hostel-blocks", "/bed-allocations", "/roll-calls"]) {
      await expectError(get(path, USER.rvGrace), 403, "forbidden");
    }
  });

  it("hides another tenant's roll call and rejects requests without entitlement", async () => {
    enableHostel(rv);
    await expectError(get(marks(ROLL_CALL.nb.morning)), 404, "not_found");
    const disabled = get("/hostel-blocks", USER.lsPriya, TENANT.littleSteps);
    await expectError(disabled, 403, "module_disabled");
  });

  it.each([
    ["/hostel-blocks", "active", "Willow House"],
    ["/hostel-rooms", "blockId", ""],
    ["/bed-allocations", "learnerId", "invalid learner id".repeat(50)],
    ["/roll-calls", "date", "2026-02-30"],
    ["/out-passes", "status", "Family weekend"],
    ["/allocation-suggestions", "decision", "invalid"],
  ])("rejects invalid %s filters without echoing the value", async (path, filter, value) => {
    enableHostel(rv);
    await expectError(
      get(`${path}?${filter}=${encodeURIComponent(value)}`),
      400,
      "invalid_request",
      filter,
    );
  });
});
