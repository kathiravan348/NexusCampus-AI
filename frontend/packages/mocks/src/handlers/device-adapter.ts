import { DeviceSimulationSchema, DeviceReportSchema } from "@nexus/contracts";
import { onlineWrite } from "./online-write";
import { newId } from "./write";
export const deviceAdapterHandlers = [
  onlineWrite(
    "post",
    "/iot-simulations",
    { module: "M80", permission: "m80.devices.manage" },
    ({ input }) => {
      const { adapter, scenario } = input(DeviceSimulationSchema);
      const body = DeviceReportSchema.parse({
        adapter,
        accepted: scenario === "normal" ? 3 : 2,
        rejected: Number(scenario === "invalid"),
        duplicates: Number(scenario === "duplicate"),
      });
      return {
        row: { id: newId("sim") },
        targetType: "deviceSimulation",
        body,
        fields: ["adapter", "scenario"],
        apply: () => undefined,
      };
    },
  ),
];
