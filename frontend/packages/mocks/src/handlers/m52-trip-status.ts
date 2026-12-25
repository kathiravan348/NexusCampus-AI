import {
  TransportTripSchema,
  TripStatusInputSchema,
  type TransportTrip,
  type TripStatusInput,
} from "@nexus/contracts";
import { ApiFailure, apiError } from "../context";
import { mockDb } from "../db";
import { failed } from "./m52-crew";
import { MANAGE, input, tenantRow, update, writeM52, type Context } from "./m52-trip-writes";
import { json } from "./write";

const DAY = 86_400_000;

interface Tap {
  readonly tripId: string;
  readonly staffId: string;
  readonly deviceId: string | null;
}

/** Who started or ended which trip, by client id; belongs to one mock database. */
const tapsByDb = new WeakMap<object, Map<string, Tap>>();
function taps() {
  const known = tapsByDb.get(mockDb.transportTrips) ?? new Map<string, Tap>();
  tapsByDb.set(mockDb.transportTrips, known);
  return known;
}

/** Whether this very tap is stored already; its client id on anything else is a conflict. */
function replayed(
  ctx: Context,
  trip: TransportTrip,
  body: Exclude<TripStatusInput, { action: "cancel" }>,
): boolean {
  const tap = taps().get(`${ctx.tenantId}:${body.action}:${body.clientId}`);
  if (!tap) return false;
  if (tap.tripId !== trip.id || tap.staffId !== ctx.staffId || tap.deviceId !== body.deviceId)
    throw new ApiFailure("conflict");
  return true;
}

/** M52: starts, ends (both safe to replay from a device) or cancels a trip. */
export const m52TripStatusHandlers = [
  writeM52("post", "/transport-trips/:id/status", MANAGE, (ctx) => {
    const old = tenantRow(mockDb.transportTrips, ctx.tenantId, ctx.id);
    const body = input(TripStatusInputSchema, ctx.raw);
    if (body.action !== "cancel" && replayed(ctx, old, body)) return json(old);
    if (body.action === "start" && failed(old)) throw new ApiFailure("conflict");
    if (old.status !== (body.action === "end" ? "running" : "scheduled"))
      throw new ApiFailure("conflict");
    if (body.action === "start" && Date.parse(body.at) < Date.parse(old.date) - DAY)
      throw apiError(422, "invalid_request", [{ path: "at", message: "Invalid field" }]);
    // The time of the tap on the device, but never in the future or before the start (D279).
    const at = body.action !== "cancel" && body.at < ctx.now ? body.at : ctx.now;
    const changes =
      body.action === "start"
        ? { status: "running", startedAt: at }
        : body.action === "end"
          ? {
              status: "completed",
              endedAt: old.startedAt !== null && at < old.startedAt ? old.startedAt : at,
              delayMinutes: body.delayMinutes,
            }
          : { status: "cancelled" };
    const result = update(
      mockDb.transportTrips,
      old,
      input(TransportTripSchema, { ...old, ...changes }),
      "transportTrip",
      Object.keys(changes),
    );
    if (body.action === "cancel") return result;
    const { action, clientId, deviceId } = body;
    return {
      ...result,
      apply: () => {
        result.apply();
        taps().set(`${ctx.tenantId}:${action}:${clientId}`, {
          tripId: old.id,
          staffId: ctx.staffId,
          deviceId,
        });
      },
    };
  }),
];
