import {
  IotDoorEventSchema,
  IotDeviceIdentitySchema,
  IotDeviceSchema,
  IotEnergyMeterSchema,
  IotEnergySuggestionSchema,
  IotReadingSchema,
  PAGE_SIZE_MAX,
  pageSchema,
  type IotAccessEvent,
  type IotDevice,
  type IotDeviceKind,
  type IotEnergySuggestion,
  type IotReading,
} from "@nexus/contracts";
import { queryKeys } from "../keys";
import { NO_PERSIST, useScopedQuery } from "../query";

/** M80 smart campus (NEX-761): access events name people, so nothing here is kept on the device. */
const all = { pageSize: PAGE_SIZE_MAX };
const DevicePage = pageSchema(IotDeviceSchema);
const IdentityPage = pageSchema(IotDeviceIdentitySchema);
const ReadingPage = pageSchema(IotReadingSchema);
const MeterPage = pageSchema(IotEnergyMeterSchema);
const AccessEventPage = pageSchema(IotDoorEventSchema);
const SuggestionPage = pageSchema(IotEnergySuggestionSchema);

export function useIotDevices(
  filters: { readonly kind?: IotDeviceKind; readonly status?: IotDevice["status"] } = {},
) {
  return useScopedQuery(
    (s) => queryKeys.m80.devices(s, filters),
    (c, signal) => c.get("/iot-devices", DevicePage, { ...all, ...filters }, { signal }),
    true,
    NO_PERSIST,
  );
}

export function useIotDeviceIdentities(filters: { readonly deviceId?: string } = {}) {
  return useScopedQuery(
    (s) => queryKeys.m80.identities(s, filters),
    (c, signal) =>
      c.get("/iot-device-identities", IdentityPage, { ...all, ...filters }, { signal }),
    true,
    NO_PERSIST,
  );
}

export function useIotReadings(
  filters: { readonly deviceId?: string; readonly metric?: IotReading["metric"] } = {},
) {
  return useScopedQuery(
    (s) => queryKeys.m80.readings(s, filters),
    (c, signal) => c.get("/iot-readings", ReadingPage, { ...all, ...filters }, { signal }),
    true,
    NO_PERSIST,
  );
}

export function useIotEnergyMeters() {
  return useScopedQuery(
    (s) => queryKeys.m80.meters(s),
    (c, signal) => c.get("/iot-energy-meters", MeterPage, all, { signal }),
    true,
    NO_PERSIST,
  );
}

export function useIotAccessEvents(
  filters: {
    readonly page?: number;
    readonly deviceId?: string;
    readonly outcome?: IotAccessEvent["outcome"];
  } = {},
) {
  return useScopedQuery(
    (s) => queryKeys.m80.accessEvents(s, filters),
    (c, signal) => c.get("/iot-access-events", AccessEventPage, { ...all, ...filters }, { signal }),
    true,
    NO_PERSIST,
  );
}

export function useIotEnergySuggestions(
  filters: { readonly decision?: IotEnergySuggestion["decision"] } = {},
) {
  return useScopedQuery(
    (s) => queryKeys.m80.energySuggestions(s, filters),
    (c, signal) =>
      c.get("/iot-energy-suggestions", SuggestionPage, { ...all, ...filters }, { signal }),
    true,
    NO_PERSIST,
  );
}
