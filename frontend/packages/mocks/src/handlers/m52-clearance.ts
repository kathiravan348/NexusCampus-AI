import { ClearanceSchema, InspectionSchema, type TransportTrip } from "@nexus/contracts";
import { ApiFailure, tenantDate, type Viewer } from "../context";
import { mockDb } from "../db";
import { passengers } from "./m52-transfer";
import { mine } from "./m52-duties";
import { tenantRow, writeM52, input } from "./m52-trip-writes";
import { get, ok } from "./route";
import { json } from "./write";

const right = "m52.attendance.take";
const inspections = new WeakMap<TransportTrip, Map<string, { count: number; staff: string }>>();
export function snapshot(trip: TransportTrip) {
  const scans = mockDb.boardingScans
    .filter((x) => x.tenantId === trip.tenantId && x.tripId === trip.id)
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at) || a.id.localeCompare(b.id));
  const onboard = new Set<string>();
  const arrived = new Set<string>();
  for (const scan of scans) {
    if (scan.event === "boarded") {
      onboard.add(scan.learnerId);
      arrived.delete(scan.learnerId);
    }
    if (scan.event === "alighted" && onboard.delete(scan.learnerId)) arrived.add(scan.learnerId);
  }
  for (const rider of passengers(trip)) if (!rider.transferred) onboard.add(rider.id);
  const cleared =
    !onboard.size &&
    [...(inspections.get(trip)?.values() ?? [])].some((x) => x.count === scans.length);
  return { cleared, arrived, onboard, scanCount: scans.length };
}
function summary(viewer: Viewer, trip: TransportTrip, at: string) {
  if (
    !mine(viewer, trip) ||
    !["running", "completed"].includes(trip.status) ||
    tenantDate(viewer.tenantId, at) !== trip.date
  )
    throw new ApiFailure("not_found");
  const { cleared, onboard, scanCount } = snapshot(trip);
  const remaining = [...onboard].map((id) => {
    const learner = tenantRow(mockDb.learners, viewer.tenantId, id);
    const person = tenantRow(mockDb.people, viewer.tenantId, learner.personId);
    return person.preferredName ?? person.legalName;
  });
  return { id: trip.id, scanCount, remaining, cleared };
}
export const clearanceHandlers = [
  get("/transport-trips/:id/clearance", { module: "M52", permission: right }, (ctx) =>
    ok(
      ClearanceSchema,
      summary(
        ctx.viewer,
        tenantRow(mockDb.transportTrips, ctx.viewer.tenantId, ctx.params["id"]),
        new Date().toISOString(),
      ),
    ),
  ),
  writeM52(
    "post",
    "/bus-inspections",
    right,
    (ctx) => {
      const body = input(InspectionSchema, ctx.raw);
      const trip = tenantRow(mockDb.transportTrips, ctx.tenantId, body.tripId);
      const row = summary(ctx.viewer, trip, body.at);
      const history = inspections.get(trip) ?? new Map<string, { count: number; staff: string }>();
      const prior = history.get(body.clientId);
      if (prior) {
        if (prior.staff !== ctx.staffId || prior.count !== body.scanCount)
          throw new ApiFailure("conflict");
        return json(row);
      }
      if (
        !trip.endedAt ||
        Date.parse(body.at) < Date.parse(trip.endedAt) ||
        Date.parse(body.at) > Date.now() ||
        row.cleared ||
        row.remaining.length ||
        row.scanCount !== body.scanCount
      )
        throw new ApiFailure("conflict");
      const result = { ...row, cleared: true };
      return {
        row: result,
        status: 200,
        targetType: "busInspection",
        fields: ["scanCount", "at"],
        apply: () => {
          history.set(body.clientId, { staff: ctx.staffId, count: body.scanCount });
          inspections.set(trip, history);
        },
      };
    },
    true,
  ),
];
