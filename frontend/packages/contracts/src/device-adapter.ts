import { z } from "zod";
export const DeviceAdapterSchema = z.enum(["gate", "tracker", "attendance"]);
export const DeviceScenarioSchema = z.enum(["normal", "duplicate", "invalid"]);
export const DeviceSimulationSchema = z.strictObject({
  adapter: DeviceAdapterSchema,
  scenario: DeviceScenarioSchema,
});
export type DeviceSimulation = z.infer<typeof DeviceSimulationSchema>;
const count = z.int().min(0).max(3);
export const DeviceReportSchema = z
  .strictObject({
    adapter: DeviceAdapterSchema,
    accepted: count,
    rejected: count,
    duplicates: count,
  })
  .refine((r) => r.accepted + r.rejected + r.duplicates === 3);
