import { EdgeCodeIssuedSchema } from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import { TENANT, USER } from "../fixtures";
import { EDGE_CONFLICT, EDGE_ENROLMENT, EDGE_NODE } from "../fixtures/ids-stage7-edge";
import { server } from "../node";

const call = (method: string, path: string, body: unknown = {}, key = crypto.randomUUID()) =>
  fetch(`http://localhost/api/v1/edge-${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      [MOCK_HEADER.tenant]: TENANT.riverside,
      [MOCK_HEADER.user]: USER.rvHelen,
      "Idempotency-Key": key,
    },
    body: method === "GET" ? undefined : JSON.stringify(body),
  });
const post = async (path: string, body?: unknown) => (await call("POST", path, body)).status;
const names = { name: "Hostel node", siteLabel: "Hostel, ground floor" };
const patch = async (id: string) => (await call("PATCH", `nodes/${id}`, names)).status;
const remove = async (id: string) => (await call("DELETE", `nodes/${id}`)).status;
const retire = (id: string, loseWaiting = false) => post(`nodes/${id}/retire`, { loseWaiting });
const decide = (id: string, body: unknown = { decision: "approve" }) =>
  post(`enrolments/${id}/decision`, body);
const settle = (id: string, resolution = "keep_server") =>
  post(`sync-conflicts/${id}/resolve`, { resolution });
const nodeRow = (id: string) => mockDb.edgeNodes.find((row) => row.id === id)!;
const add = async () => {
  const answer = await call("POST", "nodes", names);
  expect(answer.status).toBe(201);
  return EdgeCodeIssuedSchema.parse(await answer.json());
};
const requestsOf = (nodeId: string) => mockDb.edgeEnrolments.filter((r) => r.nodeId === nodeId);
const last = (nodeId: string) => requestsOf(nodeId).at(-1)!;
/** Lets the viewer decide: the request then comes from someone else. */
const askedByOther = (nodeId: string) =>
  Object.assign(last(nodeId), { requestedByStaffProfileId: "profile-of-someone-else" });
const drop = (code: string) => {
  for (const role of mockDb.roles) {
    role.permissions = role.permissions.filter((held) => held !== code);
  }
};

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  server.resetHandlers();
  resetMockDb();
});
afterAll(() => server.close());

describe("M79 adding a server", () => {
  it("shows the joining code in one answer only", async () => {
    const key = crypto.randomUUID();
    const answer = await call("POST", "nodes", names, key);
    const { nodeId, code } = EdgeCodeIssuedSchema.parse(await answer.json());
    expect((await call("POST", "nodes", names, key)).status).toBe(409);
    expect(last(nodeId)).toMatchObject({ status: "pending", codeHint: code.slice(-4) });
    const listed = await (await call("GET", "enrolments?limit=100")).text();
    expect(listed).toContain(code.slice(-4));
    expect(listed + JSON.stringify(mockDb)).not.toContain(code);
    expect(nodeRow(nodeId)).toMatchObject({ status: "enrolling", encryptionAtRest: true });
    expect(await post("nodes", { ...names, status: "active" })).toBe(422);
    expect(await post("nodes", { ...names, name: " " })).toBe(422);
  });

  it("ends the earlier code when a new one is made", async () => {
    const { nodeId } = await add();
    const first = last(nodeId).id;
    expect(await post(`nodes/${nodeId}/code`)).toBe(201);
    expect(requestsOf(nodeId).map((row) => row.status)).toEqual(["expired", "pending"]);
    expect(await decide(first)).toBe(409);
    expect(await post(`nodes/${EDGE_NODE.rvNorth}/code`)).toBe(409);
  });

  it("renames it, and removes only one that never joined", async () => {
    const { nodeId } = await add();
    expect(await retire(nodeId)).toBe(409);
    expect(await remove(nodeId)).toBe(200);
    expect(requestsOf(nodeId)).toEqual([]);
    expect(await remove(EDGE_NODE.rvNorth)).toBe(409);
    expect(await patch(EDGE_NODE.rvNorth)).toBe(200);
    expect(nodeRow(EDGE_NODE.rvNorth).name).toBe("Hostel node");
  });

  it("retires it for good, and not silently while changes wait on it", async () => {
    expect(await retire(EDGE_NODE.rvSouth)).toBe(409);
    expect(await retire(EDGE_NODE.rvSouth, true)).toBe(200);
    expect(await retire(EDGE_NODE.rvNorth)).toBe(200);
    expect(await retire(EDGE_NODE.rvNorth)).toBe(409);
    expect(await patch(EDGE_NODE.rvNorth)).toBe(409);
  });
});

describe("M79 deciding who joins", () => {
  it("needs a second person", async () => {
    const { nodeId } = await add();
    expect(await decide(last(nodeId).id)).toBe(409);
    expect(await decide(last(nodeId).id, { decision: "reject", reason: "No" })).toBe(409);
    askedByOther(nodeId);
    expect(await decide(last(nodeId).id)).toBe(200);
    expect(nodeRow(nodeId)).toMatchObject({ status: "offline", lastSeenAt: null });
    expect(nodeRow(nodeId).enrolledAt).not.toBeNull();
    expect(await decide(last(nodeId).id)).toBe(409);
  });

  it("needs a reason to turn a server down, which leaves it outside", async () => {
    const { nodeId } = await add();
    askedByOther(nodeId);
    expect(await decide(last(nodeId).id, { decision: "reject", reason: " " })).toBe(422);
    expect(await decide(last(nodeId).id, { decision: "reject", reason: "Wrong place" })).toBe(200);
    expect(last(nodeId)).toMatchObject({ status: "rejected", rejectionReason: "Wrong place" });
    expect(nodeRow(nodeId).status).toBe("enrolling");
  });

  it("is over when the code ran out", async () => {
    const { nodeId } = await add();
    Object.assign(askedByOther(nodeId), { expiresAt: new Date(Date.now() - 1000).toISOString() });
    expect(await decide(last(nodeId).id)).toBe(409);
  });
});

describe("M79 settling conflicts", () => {
  it("never lets a server overwrite a safety or append-only record", async () => {
    expect(await settle(EDGE_CONFLICT.rvGate, "keep_client")).toBe(409);
    const wallet = mockDb.edgeConflicts.find((row) => row.id === EDGE_CONFLICT.rvWallet)!;
    wallet.mergeRule = "append-only";
    expect(await settle(EDGE_CONFLICT.rvWallet, "keep_client")).toBe(409);
    expect(await settle(EDGE_CONFLICT.rvGate)).toBe(200);
  });

  it("happens once, and joining versions is not offered", async () => {
    expect(await settle(EDGE_CONFLICT.rvWallet, "merged")).toBe(422);
    expect(await settle(EDGE_CONFLICT.rvWallet, "keep_client")).toBe(200);
    expect(await settle(EDGE_CONFLICT.rvWallet)).toBe(409);
  });
});

describe("M79 access", () => {
  const manage = (id: string) =>
    Promise.all([patch(id), post(`nodes/${id}/code`), retire(id), remove(id)]);

  it("hides another institution's servers, requests and conflicts", async () => {
    const own = await manage(EDGE_NODE.littleSteps);
    const other = [await decide(EDGE_ENROLMENT.lsPending), await settle(EDGE_CONFLICT.nbPass)];
    expect([...own, ...other]).toEqual(Array(6).fill(404));
  });

  it("needs a right of its own for each duty", async () => {
    drop("m79.edge.manage");
    const own = [await post("nodes", names), ...(await manage(EDGE_NODE.rvNorth))];
    expect(own).toEqual(Array(5).fill(403));
    drop("m79.enrolment.decide");
    drop("m79.conflicts.resolve");
    expect(await decide(EDGE_ENROLMENT.rvNorth)).toBe(403);
    expect(await settle(EDGE_CONFLICT.rvGate)).toBe(403);
  });
});
