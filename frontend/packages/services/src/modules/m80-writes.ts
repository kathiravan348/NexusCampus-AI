import {
  IotDeviceIdentitySchema,
  IotDeviceSchema,
  IotEdgeNodeOptionSchema,
  IotEnergySuggestionSchema,
  type IotDeviceInput,
  type IotDeviceNameInput,
  type IotEnergyDecisionInput,
} from "@nexus/contracts";
import { z } from "zod";
import { queryKeys, type KeyScope } from "../keys";
import { NO_PERSIST, useScopedQuery } from "../query";
import { useOnlineWrite } from "./online-write";

/** M80 device, certificate and energy idea changes (NEX-771, D277): online only. */
interface Change<T> {
  readonly id: string;
  readonly input: T;
}
const devices = (s: KeyScope) => queryKeys.m80.devices(s, null).slice(0, -1);
const identities = (s: KeyScope) => queryKeys.m80.identities(s, null).slice(0, -1);
const meters = (s: KeyScope) => queryKeys.m80.meters(s);
const ideas = (s: KeyScope) => queryKeys.m80.energySuggestions(s, null).slice(0, -1);
const at = (id: string, step = "") => `/iot-devices/${encodeURIComponent(id)}${step}`;

/** The campus servers that a new door reader can work through. */
export function useIotEdgeNodeOptions(enabled: boolean) {
  return useScopedQuery(
    (s) => queryKeys.m80.edgeNodes(s),
    (c, signal) =>
      c.get("/iot-edge-nodes", z.array(IotEdgeNodeOptionSchema), undefined, { signal }),
    enabled,
    NO_PERSIST,
  );
}

export const useAddIotDevice = () =>
  useOnlineWrite(
    "POST",
    (body: IotDeviceInput) => ({ path: "/iot-devices", body }),
    IotDeviceSchema,
    [devices, meters],
  );

export const useRenameIotDevice = () =>
  useOnlineWrite(
    "PATCH",
    ({ id, input }: Change<IotDeviceNameInput>) => ({ path: at(id), body: input }),
    IotDeviceSchema,
    [devices],
  );

/** Only for a device that never started. */
export const useRemoveIotDevice = () =>
  useOnlineWrite("DELETE", (id: string) => ({ path: at(id) }), IotDeviceSchema, [devices, meters]);

/** The first certificate puts a device into use; a later one ends the one before it. */
export const useGiveIotCertificate = () =>
  useOnlineWrite(
    "POST",
    (id: string) => ({ path: at(id, "/certificate") }),
    IotDeviceIdentitySchema,
    [devices, identities],
  );

export const useWithdrawIotCertificate = () =>
  useOnlineWrite(
    "POST",
    (id: string) => ({ path: at(id, "/certificate/withdraw") }),
    IotDeviceIdentitySchema,
    [identities],
  );

export const useRetireIotDevice = () =>
  useOnlineWrite("POST", (id: string) => ({ path: at(id, "/retire") }), IotDeviceSchema, [
    devices,
    identities,
  ]);

/** Records a decision; it changes no device. */
export const useDecideEnergyIdea = () =>
  useOnlineWrite(
    "POST",
    ({ id, input }: Change<IotEnergyDecisionInput>) => ({
      path: `/iot-energy-suggestions/${encodeURIComponent(id)}/decision`,
      body: input,
    }),
    IotEnergySuggestionSchema,
    [ideas],
  );
