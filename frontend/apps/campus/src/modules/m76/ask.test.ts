import { expect, it } from "vitest";
import { readAsk } from "./ask";

const get = (path: unknown, query?: unknown) => ({ nexus: 1, id: 7, type: "get", path, query });

it("reads a plain question", () => {
  expect(readAsk(get("/tenant"))).toEqual({ type: "get", id: 7, path: "/tenant", query: {} });
  expect(readAsk(get("/class-groups/cg_1", { page: 2, q: "a&b" }))).toMatchObject({
    query: { page: 2, q: "a&b" },
  });
  expect(readAsk({ nexus: 1, id: 7, type: "context" })).toEqual({ type: "context", id: 7 });
});

it.each([
  "https://example.test/x",
  "//example.test/x",
  "/../control",
  "/a/../b",
  "/a%2e%2e/b",
  "/a?x=1",
  "/a#b",
  "/a\\b",
  "/a//b",
  "/a/",
  "a",
  "",
  7,
  `/${"a".repeat(400)}`,
])("refuses the path %s", (path) => {
  expect(readAsk(get(path))).toEqual({ type: "refused", id: 7 });
});

it("refuses other kinds, and queries that are not plain", () => {
  expect(readAsk({ ...get("/tenant"), type: "post" })).toEqual({ type: "refused", id: 7 });
  for (const query of [[], "x", null, { a: {} }, { a: null }])
    expect(readAsk(get("/tenant", query))).toEqual({ type: "refused", id: 7 });
});

it("does not answer what is no question", () => {
  for (const value of [null, "x", [], {}, { nexus: 2, id: 1 }, { nexus: 1, id: "1" }, { nexus: 1 }])
    expect(readAsk(value)).toBeNull();
});
