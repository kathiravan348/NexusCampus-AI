import { LearnerSchema, PersonSchema, pageSchema } from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import { LEARNER, TENANT, USER } from "../fixtures";
import { server } from "../node";

const headers = (user: string) => ({
  [MOCK_HEADER.tenant]: TENANT.littleSteps,
  [MOCK_HEADER.user]: user,
});
const get = (path: string, user: string = USER.lsPriya) =>
  fetch(`http://localhost/api/v1${path}`, { headers: headers(user) });
const search = (path: string, body: object, user: string = USER.lsPriya) =>
  fetch(`http://localhost/api/v1${path}/search`, {
    method: "POST",
    headers: headers(user),
    body: JSON.stringify(body),
  });
const learnersOf = async (answer: Response) => pageSchema(LearnerSchema).parse(await answer.json());
const peopleOf = async (answer: Response) => pageSchema(PersonSchema).parse(await answer.json());

const learner = (id: string) => mockDb.learners.find((row) => row.id === id)!;
const personOf = (id: string) => mockDb.people.find((row) => row.id === learner(id).personId)!;

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  server.resetHandlers();
  resetMockDb();
});
afterAll(() => server.close());

describe("search, filters and order (NEX-890)", () => {
  it("finds a learner by parts of the name in any order, and by number", async () => {
    const words = personOf(LEARNER.lsKavya).legalName.toUpperCase().split(" ").reverse().join(" ");
    const byName = await learnersOf(await search("/learners", { search: words }));
    expect(byName.items.map((row) => row.id)).toContain(LEARNER.lsKavya);
    const { learnerNumber } = learner(LEARNER.lsKavya);
    const byNumber = await learnersOf(await search("/learners", { search: learnerNumber }));
    expect(byNumber.items.map((row) => row.id)).toEqual([LEARNER.lsKavya]);
    expect((await learnersOf(await search("/learners", { search: "%" }))).total).toBe(0);
  });

  it("narrows by status, class and ids and keeps the total", async () => {
    const all = await learnersOf(await get("/learners"));
    const here = await learnersOf(await get("/learners?status=enrolled&pageSize=1"));
    expect(here.total).toBe(all.items.filter((row) => row.status === "enrolled").length);
    expect(here.items).toHaveLength(1);
    const place = mockDb.enrolments.find(
      (row) => row.learnerId === LEARNER.lsKavya && row.effectiveTo === null,
    )!;
    const inClass = await learnersOf(await get(`/learners?classGroupId=${place.classGroupId}`));
    expect(inClass.items.map((row) => row.id)).toContain(LEARNER.lsKavya);
    const two = await learnersOf(await get(`/learners?ids=${LEARNER.lsKavya},nobody`));
    expect(two.items.map((row) => row.id)).toEqual([LEARNER.lsKavya]);
    const { roleProfileId, institutionId } = learner(LEARNER.lsKavya);
    const byProfile = `/learners?roleProfileIds=${roleProfileId},nobody&institutionId=`;
    expect((await learnersOf(await get(byProfile + institutionId))).items).toHaveLength(1);
    expect((await learnersOf(await get(`${byProfile}elsewhere`))).total).toBe(0);
  });

  it("orders by name and turns the order round", async () => {
    const shown = ({ items }: { items: { preferredName: string | null; legalName: string }[] }) =>
      items.map((row) => row.preferredName ?? row.legalName);
    const up = shown(await peopleOf(await get("/people?kind=learner&sort=name&pageSize=200")));
    const down = shown(await peopleOf(await get("/people?kind=learner&sort=-name&pageSize=200")));
    expect(up.length).toBeGreaterThan(1);
    expect(up).toEqual([...up].sort(new Intl.Collator("en").compare));
    expect(down[0]).toBe(up.at(-1));
  });

  it("answers 400 to an unknown value and to more than 100 ids", async () => {
    expect((await get("/learners?status=gone")).status).toBe(400);
    expect((await get("/people?sort=email")).status).toBe(400);
    const ids = Array.from({ length: 101 }, (_, i) => `x${i}`).join(",");
    expect((await get(`/people?ids=${ids}`)).status).toBe(400);
    expect((await search("/people", { search: " " })).status).toBe(400);
  });

  it("does not find a name that the viewer may not read", async () => {
    mockDb.roles = mockDb.roles.map((role) => ({
      ...role,
      permissions: role.permissions.filter((code) => code !== "m02.user.read"),
    }));
    const name = personOf(LEARNER.lsKavya).legalName;
    expect((await learnersOf(await search("/learners", { search: name }))).total).toBe(0);
    const { learnerNumber } = learner(LEARNER.lsKavya);
    expect((await learnersOf(await search("/learners", { search: learnerNumber }))).total).toBe(1);
  });
});
