import { it, expect } from "vitest";
import { ReaderLinkInputSchema, ReaderScanSchema } from "./reader-results";
it("requires ordered mapping dates and keeps machine codes off named results", () => {
  const base = {
    deviceId: "device",
    profileId: "profile",
    machineCode: "sample",
    startsOn: "2026-01-01",
    endsOn: "2026-01-02",
  };
  expect(ReaderLinkInputSchema.safeParse(base).success).toBe(true);
  expect(ReaderLinkInputSchema.safeParse({ ...base, endsOn: "2025-01-01" }).success).toBe(false);
  const result = {
    deviceId: "device",
    id: "result",
    name: "Example",
    direction: "in",
    scannedAt: "2026-01-01T00:00:00Z",
    receivedAt: "2026-01-01T00:01:00Z",
  };
  expect(ReaderScanSchema.safeParse(result).success).toBe(true);
  expect(ReaderScanSchema.safeParse({ ...result, machineCode: "sample" }).success).toBe(false);
});
