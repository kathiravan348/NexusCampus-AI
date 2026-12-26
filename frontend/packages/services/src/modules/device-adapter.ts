import {
  DeviceSimulationSchema,
  DeviceReportSchema,
  type DeviceSimulation,
} from "@nexus/contracts";
import { useOnlineWrite } from "./online-write";
export function useDeviceSimulation() {
  return useOnlineWrite(
    "POST",
    (body: DeviceSimulation) => ({
      path: "/iot-simulations",
      body: DeviceSimulationSchema.parse(body),
    }),
    DeviceReportSchema,
    [],
  );
}
