import {
  SourceSettingsSchema,
  SourceStatusSchema,
  TrackerRegistrationSchema,
  PositionExpirySchema,
  PositionReceiptSchema,
  PhoneOptionSchema,
  PhoneSampleSchema,
  pageSchema,
  type SourceSettings,
  type TrackerRegistration,
  type PositionExpiry,
  type PhoneSample,
} from "@nexus/contracts";
import { queryKeys } from "../keys";
import { useScopedQuery, NO_PERSIST } from "../query";
import { useOnlineWrite } from "./online-write";
export function usePositionSettings(vehicleId: string) {
  const query = useScopedQuery(
    (s) => queryKeys.m52.source(s, vehicleId),
    (c, signal) =>
      c.get("/position-sources/" + encodeURIComponent(vehicleId), SourceStatusSchema, undefined, {
        signal,
      }),
    !!vehicleId,
    NO_PERSIST,
  );
  const save = useOnlineWrite(
    "POST",
    (data: SourceSettings) => ({
      path: "/position-sources",
      body: SourceSettingsSchema.parse(data),
    }),
    SourceStatusSchema,
    [(s) => queryKeys.m52.source(s, vehicleId), (s) => queryKeys.m52.phones(s)],
  );
  const certificate = useOnlineWrite(
    "POST",
    (data: TrackerRegistration) => ({
      path: "/position-certificates",
      body: TrackerRegistrationSchema.parse(data),
    }),
    SourceStatusSchema,
    [(s) => queryKeys.m52.source(s, vehicleId)],
  );
  return { query, save, certificate };
}
export function usePositionExpiry(tripId: string) {
  return useOnlineWrite(
    "POST",
    (data: PositionExpiry) => ({
      path: "/position-expiry",
      body: PositionExpirySchema.parse(data),
    }),
    SourceStatusSchema,
    [(s) => queryKeys.m52.positions(s, tripId)],
  );
}
const options = pageSchema(PhoneOptionSchema);
export function usePositionPhones() {
  const query = useScopedQuery(
    (s) => queryKeys.m52.phones(s),
    (c, signal) => c.get("/position-phones", options, { pageSize: 100 }, { signal }),
    true,
    NO_PERSIST,
  );
  const send = useOnlineWrite(
    "POST",
    (data: PhoneSample) => ({ path: "/position-phones", body: PhoneSampleSchema.parse(data) }),
    PositionReceiptSchema,
    [],
  );
  return { query, send };
}
