import { describe, expect, it } from "vitest";
import { AttentionEntrySchema, AttentionSchema } from "./attention";

const entry = {
  code: "registers",
  moduleId: "M17",
  count: 3,
  late: 2,
  oldestOn: "2026-12-20",
  urgency: "warning",
  href: "/attendance",
};

describe("Attention contract", () => {
  it("accepts counts with a link and a day", () => {
    expect(AttentionEntrySchema.parse(entry)).toEqual(entry);
    expect(AttentionEntrySchema.safeParse({ ...entry, oldestOn: null }).success).toBe(true);
  });

  it.each([
    ["nothing waiting", { count: 0, late: 0 }],
    ["more late than waiting", { late: 4 }],
    ["an outside link", { href: "//example.com" }],
    ["a person", { learnerId: "lrn-1" }],
    ["an unknown kind", { code: "health" }],
  ])("refuses %s", (_name, change) => {
    expect(AttentionEntrySchema.safeParse({ ...entry, ...change }).success).toBe(false);
  });

  it("only lists kinds that were checked", () => {
    const list = { entries: [entry], checked: ["registers"], generatedAt: "2026-12-26T08:00:00Z" };
    expect(AttentionSchema.safeParse(list).success).toBe(true);
    expect(AttentionSchema.safeParse({ ...list, checked: ["marks"] }).success).toBe(false);
  });
});
