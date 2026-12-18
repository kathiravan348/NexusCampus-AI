import { describe, expect, it } from "vitest";
import { PlacementFileUploadRequestSchema } from "./placement-files";

describe("placement files", () => {
  const input = {
    kind: "resume",
    applicationId: null,
    contentType: "application/pdf",
    sizeBytes: 1,
    sha256: "a".repeat(64),
  };
  it("accepts only bounded PDF metadata and the correct application scope", () => {
    expect(PlacementFileUploadRequestSchema.safeParse(input).success).toBe(true);
    for (const change of [
      { sizeBytes: 0 },
      { sizeBytes: 5 * 1024 * 1024 + 1 },
      { contentType: "image/png" },
      { sha256: "A".repeat(64) },
      { applicationId: "application" },
      { kind: "offer_letter" },
      { name: "private.pdf" },
    ]) {
      expect(PlacementFileUploadRequestSchema.safeParse({ ...input, ...change }).success).toBe(
        false,
      );
    }
    expect(
      PlacementFileUploadRequestSchema.safeParse({
        ...input,
        kind: "offer_letter",
        applicationId: "application",
      }).success,
    ).toBe(true);
  });
});
