import { TripMessagesSchema, TripReadinessSchema } from "@nexus/contracts";
import { scopedTrip } from "./m66";
import { scopedJourneyTrip } from "./m66-journey-store";
import { buildMessages } from "./m66-messages-store";
import { buildReadiness } from "./m66-readiness-store";
import { get, ok } from "./route";

const READ = { module: "M66", permission: "m66.trips.read" } as const;

export const m66ReadinessHandlers = [
  get("/trips/:id/readiness", READ, (ctx) => {
    const { trip, staffId } = scopedJourneyTrip(ctx.viewer, ctx.params["id"]);
    return ok(TripReadinessSchema, buildReadiness(ctx.viewer, trip, staffId));
  }),
  get("/trips/:id/messages", READ, (ctx) => {
    const trip = scopedTrip(ctx.viewer, ctx.params["id"] ?? "");
    return ok(TripMessagesSchema, buildMessages(ctx.viewer, trip));
  }),
];
