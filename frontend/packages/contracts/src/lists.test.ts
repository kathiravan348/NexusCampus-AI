import { describe, expect, it } from "vitest";
import {
  LIST_IDS_MAX,
  LearnerFilterSchema,
  LearnerSearchSchema,
  PersonSearchSchema,
} from "./lists";

describe("list filters (NEX-890)", () => {
  it("fills in the page of a search and trims the words", () => {
    expect(LearnerSearchSchema.parse({ search: "  arun k " })).toEqual({
      search: "arun k",
      page: 1,
      pageSize: 50,
    });
  });

  it("refuses empty words, unknown filters and too many ids", () => {
    expect(PersonSearchSchema.safeParse({ search: "  " }).success).toBe(false);
    expect(PersonSearchSchema.safeParse({ search: "a", email: "x" }).success).toBe(false);
    const ids = Array.from({ length: LIST_IDS_MAX + 1 }, (_, i) => `lrn-${i}`);
    expect(LearnerFilterSchema.safeParse({ ids }).success).toBe(false);
    expect(LearnerFilterSchema.safeParse({ ids: ids.slice(1) }).success).toBe(true);
    expect(LearnerFilterSchema.safeParse({ roleProfileIds: ids }).success).toBe(false);
    expect(LearnerFilterSchema.safeParse({ institutionId: "ins-1" }).success).toBe(true);
    expect(LearnerFilterSchema.safeParse({ sort: "email" }).success).toBe(false);
  });
});
