import {
  FacilityBookingSchema,
  MaintenanceAiTriageSchema,
  MaintenancePlanSchema,
  MaintenanceTicketSchema,
  compareFacilityInstants,
  pageSchema,
  type FacilityBookingInput,
  type MaintenanceTicket,
  type MaintenanceTicketInput,
  type MaintenanceTicketStatus,
  type MaintenanceTicketStatusInput,
  type FacilityBooking,
} from "@nexus/contracts";
import { ApiFailure, ofTenant, type Viewer } from "../context";
import { mockDb } from "../db";
import { byText, found, get, list, newest, ok, param, ranked, sorted } from "./route";

const BOOKING_READ = { module: "M59", permission: "m59.booking.read" } as const;
const TICKET_READ = {
  module: "M59",
  permission: ["m59.facility.manage", "m59.ticket.create"],
} as const;
const MANAGE = { module: "M59", permission: "m59.facility.manage" } as const;

function canManage(viewer: Viewer): boolean {
  return viewer.permissions.has("m59.facility.manage");
}

function tenantFilter(
  rows: readonly { readonly id: string; readonly tenantId: string }[],
  tenantId: string,
  url: URL,
  key: string,
): string | null {
  const id = param(url, key);
  if (id !== null && !ofTenant(rows, tenantId).some((row) => row.id === id)) {
    throw new ApiFailure("not_found");
  }
  return id;
}

export function activeStaff(tenantId: string, today: string) {
  return ofTenant(mockDb.roleProfiles, tenantId).filter(
    (row) =>
      row.kind === "staff" &&
      row.status === "active" &&
      row.effectiveFrom <= today &&
      (row.effectiveTo === null || today <= row.effectiveTo),
  );
}

export function locate<T extends { tenantId: string; id: string }>(
  rows: readonly T[],
  { tenantId, id }: { tenantId: string; id: unknown },
) {
  const index = rows.findIndex((row) => row.tenantId === tenantId && row.id === id);
  return { index, row: found(rows[index]) };
}

export function requireFacilityRow<T extends { tenantId: string; id: string }>(
  rows: () => readonly T[],
) {
  return (ctx: { tenantId: string; id: unknown }) => {
    locate(rows(), ctx);
  };
}

export function invalidFacilityFields(...paths: string[]): never {
  throw new ApiFailure(
    "invalid_request",
    paths.map((path) => ({ path, message: "Invalid facilities field" })),
  );
}

export function maintenanceTicketWriteResult(ticket: MaintenanceTicket, status: number) {
  const { id, tenantId, reportedByPersonId } = ticket;
  return {
    body: ticket,
    status,
    replay: () => {
      const { row } = locate(mockDb.maintenanceTickets, { tenantId, id });
      if (row.reportedByPersonId !== reportedByPersonId) throw new ApiFailure("not_found");
      return { body: MaintenanceTicketSchema.parse(row), status: 200 };
    },
  };
}

export function requireMaintenanceLocation(
  tenantId: string,
  { roomId, assetId }: Pick<MaintenanceTicketInput, "roomId" | "assetId">,
) {
  if (roomId !== null && !ofTenant(mockDb.rooms, tenantId).some(({ id }) => id === roomId))
    invalidFacilityFields("roomId");
  if (assetId !== null && !ofTenant(mockDb.assets, tenantId).some(({ id }) => id === assetId))
    invalidFacilityFields("assetId");
}

const statusSources: Record<
  MaintenanceTicketStatusInput["status"],
  readonly MaintenanceTicketStatus[]
> = {
  assigned: ["open", "assigned", "in_progress", "on_hold"],
  in_progress: ["assigned", "on_hold"],
  on_hold: ["in_progress"],
  resolved: ["in_progress", "on_hold"],
  closed: ["resolved"],
};

export function validMaintenanceTransition(
  current: MaintenanceTicketStatus,
  next: MaintenanceTicketStatusInput["status"],
) {
  return statusSources[next].includes(current);
}

/** Checks half-open intervals in UTC and the room institution's timetable. */
export function requireFreeFacilityRoom(
  tenantId: string,
  { roomId, startsAt, endsAt }: Pick<FacilityBookingInput, "roomId" | "startsAt" | "endsAt">,
) {
  const booked = ofTenant(mockDb.facilityBookings, tenantId).some(
    (booking) =>
      booking.roomId === roomId &&
      booking.status === "confirmed" &&
      compareFacilityInstants(startsAt, booking.endsAt) < 0 &&
      compareFacilityInstants(booking.startsAt, endsAt) < 0,
  );
  if (booked) throw new ApiFailure("conflict");

  const slots = ofTenant(mockDb.timetableSlots, tenantId).filter((slot) => slot.roomId === roomId);
  if (!slots.length) return;
  const room = found(ofTenant(mockDb.rooms, tenantId).find(({ id }) => id === roomId));
  const institution = found(
    ofTenant(mockDb.institutions, tenantId).find(({ id }) => id === room.institutionId),
  );
  const local = new Intl.DateTimeFormat("sv-SE", {
    timeZone: institution.locale.timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  const minuteMs = 60_000;
  const floorMinute = (time: string) => Math.floor(Date.parse(time) / minuteMs) * minuteMs;
  const lastMinute = floorMinute(endsAt);
  const stop =
    compareFacilityInstants(new Date(lastMinute).toISOString(), endsAt) < 0
      ? lastMinute + minuteMs
      : lastMinute;
  let day = "";
  let daySlots: typeof slots = [];
  // Timetable boundaries have minute precision. Walking the covered UTC minutes also includes both
  // copies of a repeated local hour and skips nonexistent local time at spring-forward.
  for (let minute = floorMinute(startsAt); minute < stop; minute += minuteMs) {
    const stamp = local.format(minute);
    const localDay = stamp.slice(0, 10);
    if (localDay !== day) {
      day = localDay;
      const weekday = new Date(`${day}T00:00:00Z`).getUTCDay() || 7;
      daySlots = slots.filter(
        (slot) =>
          slot.weekday === weekday &&
          slot.effectiveFrom <= day &&
          (slot.effectiveTo === null || day <= slot.effectiveTo),
      );
    }
    const time = stamp.slice(-5);
    if (daySlots.some(({ start, end }) => start <= time && time < end)) {
      throw new ApiFailure("conflict");
    }
  }
}

const OPEN = ["open", "assigned", "in_progress", "on_hold"];

/** What is still to come, the next one first, then what is over, the latest first. */
function nextFirst(now: string) {
  return (a: FacilityBooking, b: FacilityBooking) => {
    const [aheadA, aheadB] = [a.endsAt >= now, b.endsAt >= now];
    if (aheadA !== aheadB) return aheadA ? -1 : 1;
    return aheadA ? a.startsAt.localeCompare(b.startsAt) : b.startsAt.localeCompare(a.startsAt);
  };
}

export const m59Handlers = [
  get("/facility-bookings", BOOKING_READ, (ctx) => {
    const tenantRows = ofTenant(mockDb.facilityBookings, ctx.viewer.tenantId);
    const rows = canManage(ctx.viewer)
      ? tenantRows
      : tenantRows.filter((row) => row.bookedByPersonId === ctx.viewer.personId);
    return list(
      ctx,
      sorted(
        rows,
        ranked((row) => row.status, ["requested"]),
        nextFirst(new Date().toISOString()),
      ),
      pageSchema(FacilityBookingSchema),
    );
  }),
  get("/maintenance-tickets", TICKET_READ, (ctx) => {
    const tenantRows = ofTenant(mockDb.maintenanceTickets, ctx.viewer.tenantId);
    const rows = canManage(ctx.viewer)
      ? tenantRows
      : tenantRows.filter((row) => row.reportedByPersonId === ctx.viewer.personId);
    return list(
      ctx,
      sorted(
        rows,
        ranked(
          (row) => (OPEN.includes(row.status) ? row.priority : "done"),
          ["urgent"],
          ["high"],
          ["normal"],
          ["low"],
        ),
        newest((row) => row.reportedAt),
      ),
      pageSchema(MaintenanceTicketSchema),
    );
  }),
  get("/maintenance-tickets/:id", TICKET_READ, (ctx) => {
    const row = found(
      ofTenant(mockDb.maintenanceTickets, ctx.viewer.tenantId).find(
        (item) => item.id === ctx.params["id"],
      ),
    );
    if (!canManage(ctx.viewer) && row.reportedByPersonId !== ctx.viewer.personId) {
      throw new ApiFailure("not_found");
    }
    return ok(MaintenanceTicketSchema, row);
  }),
  get("/maintenance-plans", MANAGE, (ctx) =>
    list(
      ctx,
      sorted(
        ofTenant(mockDb.maintenancePlans, ctx.viewer.tenantId),
        (a, b) => Number(b.active) - Number(a.active),
        byText((plan) => plan.nextDueOn),
      ),
      pageSchema(MaintenancePlanSchema),
    ),
  ),
  get("/maintenance-ai-triages", MANAGE, (ctx) => {
    const tenantId = ctx.viewer.tenantId;
    const ticketId = tenantFilter(mockDb.maintenanceTickets, tenantId, ctx.url, "ticketId");
    const rows = ofTenant(mockDb.maintenanceAiTriages, tenantId).filter(
      (row) => ticketId === null || row.ticketId === ticketId,
    );
    return list(ctx, rows, pageSchema(MaintenanceAiTriageSchema));
  }),
];
