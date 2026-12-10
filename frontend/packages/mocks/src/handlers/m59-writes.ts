import {
  FacilityBookingDecisionInputSchema,
  FacilityBookingInputSchema,
  FacilityBookingSchema,
  MaintenanceAiTriageSchema,
  MaintenanceTicketInputSchema,
  MaintenanceTicketSchema,
  MaintenanceTicketStatusInputSchema,
  MaintenanceTriageDecisionInputSchema,
  compareFacilityInstants,
} from "@nexus/contracts";
import { HttpResponse, http, type JsonBodyType } from "msw";
import { z } from "zod";
import {
  ApiFailure,
  apiError,
  entitled,
  failureResponse,
  ofTenant,
  readViewer,
  tenantDate,
} from "../context";
import { mockDb } from "../db";
import { applyScenario, readScenario } from "../scenarios";
import { activeStaff, locate, requireFreeFacilityRoom, validMaintenanceTransition } from "./m59";
import { API_BASE, found } from "./route";

const MANAGE = "m59.facility.manage";
const BOOK = "m59.booking.create";
const REPORT = "m59.ticket.create";

type Context = {
  tenantId: string;
  personId: string;
  staffId: string;
  manager: boolean;
  at: string;
  today: string;
  id: unknown;
};

type Result = { body: JsonBodyType; status?: number; replayStatus?: number };
const replays = new WeakMap<object, Map<string, Result>>();

function invalid(...paths: string[]): never {
  throw new ApiFailure(
    "invalid_request",
    paths.map((path) => ({ path, message: "Invalid facilities field" })),
  );
}

function post<Input>(
  path: string,
  schema: z.ZodType<Input>,
  staffPermission: typeof BOOK | typeof REPORT | null,
  action: (ctx: Context, input: Input) => Result,
  authorize?: (ctx: Context) => void,
) {
  return http.post(`*${API_BASE}${path}`, async ({ request, params }) => {
    const early = await applyScenario(readScenario(request));
    if (early) return early;
    try {
      const { tenantId, userId, personId, permissions } = readViewer(request);
      if (!entitled(tenantId, "M59")) throw new ApiFailure("module_disabled");
      const manager = permissions.has(MANAGE);
      if (!manager && !(staffPermission && permissions.has(staffPermission)))
        throw new ApiFailure("forbidden");
      const now = new Date();
      const today = tenantDate(tenantId, now);
      const staff = activeStaff(tenantId, today).find((row) => row.personId === personId);
      if (!staff) throw new ApiFailure("forbidden");
      const key = request.headers.get("Idempotency-Key")?.trim();
      if (!key)
        return apiError(400, "invalid_request", [
          { path: "Idempotency-Key", message: "Idempotency-Key is required" },
        ]);
      const raw: unknown = request.body === null ? {} : await request.json().catch(() => undefined);
      const ctx = {
        tenantId,
        personId,
        staffId: staff.id,
        manager,
        at: now.toISOString(),
        today,
        id: params["id"],
      };
      authorize?.(ctx);
      const table = mockDb.facilityBookings;
      let cache = replays.get(table);
      if (!cache) replays.set(table, (cache = new Map()));
      const replayKey = JSON.stringify([tenantId, userId, new URL(request.url).pathname, key]);
      const replay = cache.get(replayKey);
      if (replay)
        return HttpResponse.json(replay.body, {
          status: replay.replayStatus ?? replay.status ?? 200,
        });
      const parsed = schema.safeParse(raw);
      if (!parsed.success)
        invalid(...parsed.error.issues.map((issue) => issue.path.join(".") || "body"));
      const result = action(ctx, parsed.data);
      cache.set(replayKey, result);
      return HttpResponse.json(result.body, { status: result.status ?? 200 });
    } catch (error) {
      if (!(error instanceof ApiFailure)) throw error;
      return error.code === "invalid_request"
        ? apiError(422, error.code, error.details)
        : failureResponse(error);
    }
  });
}

const requestBooking = post(
  "/facility-bookings",
  FacilityBookingInputSchema,
  BOOK,
  (ctx, input) => {
    const { tenantId, personId, at } = ctx;
    const room = ofTenant(mockDb.rooms, tenantId).find(({ id }) => id === input.roomId);
    if (!room?.active) invalid("roomId");
    if (compareFacilityInstants(input.startsAt, at) < 0) invalid("startsAt");
    if (input.attendees !== null && room.capacity !== null && input.attendees > room.capacity)
      invalid("attendees");
    requireFreeFacilityRoom(tenantId, input);
    const row = FacilityBookingSchema.parse({
      ...input,
      id: crypto.randomUUID(),
      tenantId,
      bookedByPersonId: personId,
      status: "requested",
      decidedByStaffProfileId: null,
      decidedAt: null,
      rejectionNote: null,
      createdAt: at,
      updatedAt: at,
    });
    mockDb.facilityBookings.push(row);
    return { body: row, status: 201 };
  },
);

const decideBooking = post(
  "/facility-bookings/:id/decision",
  FacilityBookingDecisionInputSchema,
  null,
  (ctx, { decision, rejectionNote }) => {
    const rows = mockDb.facilityBookings;
    const { index, row } = locate(rows, ctx);
    if (row.status !== "requested") throw new ApiFailure("conflict");
    if (decision === "confirmed") requireFreeFacilityRoom(ctx.tenantId, row);
    const updated = FacilityBookingSchema.parse({
      ...row,
      status: decision,
      decidedByStaffProfileId: ctx.staffId,
      decidedAt: ctx.at,
      rejectionNote: rejectionNote ?? null,
      updatedAt: ctx.at,
    });
    rows[index] = updated;
    return { body: updated };
  },
);

const cancelBooking = post(
  "/facility-bookings/:id/cancel",
  z.strictObject({}),
  BOOK,
  (ctx) => {
    const rows = mockDb.facilityBookings;
    const { index, row } = locate(rows, ctx);
    if (
      (row.status !== "requested" && row.status !== "confirmed") ||
      compareFacilityInstants(row.endsAt, ctx.at) <= 0
    )
      throw new ApiFailure("conflict");
    const updated = FacilityBookingSchema.parse({
      ...row,
      status: "cancelled",
      decidedByStaffProfileId: null,
      decidedAt: null,
      rejectionNote: null,
      updatedAt: ctx.at,
    });
    rows[index] = updated;
    return { body: updated };
  },
  (ctx) => {
    const { row } = locate(mockDb.facilityBookings, ctx);
    if (!ctx.manager && row.bookedByPersonId !== ctx.personId) throw new ApiFailure("not_found");
  },
);

const raiseTicket = post(
  "/maintenance-tickets",
  MaintenanceTicketInputSchema,
  REPORT,
  (ctx, input) => {
    const { tenantId, personId, at } = ctx;
    const existing = ofTenant(mockDb.maintenanceTickets, tenantId).find(
      (row) => row.clientId === input.clientId,
    );
    if (existing) {
      if (existing.reportedByPersonId !== personId) throw new ApiFailure("not_found");
      return { body: existing };
    }
    const { roomId, assetId, reportedAt } = input;
    if (roomId !== null && !ofTenant(mockDb.rooms, tenantId).some(({ id }) => id === roomId))
      invalid("roomId");
    if (assetId !== null && !ofTenant(mockDb.assets, tenantId).some(({ id }) => id === assetId))
      invalid("assetId");
    if (compareFacilityInstants(reportedAt, at) > 0) invalid("reportedAt");
    const institution = found(ofTenant(mockDb.institutions, tenantId)[0]);
    const row = MaintenanceTicketSchema.parse({
      ...input,
      id: crypto.randomUUID(),
      tenantId,
      institutionId: institution.id,
      photoFileIds: [],
      reportedByPersonId: personId,
      status: "open",
      assignedToStaffProfileId: null,
      resolvedAt: null,
      resolutionNote: null,
      createdAt: at,
      updatedAt: at,
    });
    mockDb.maintenanceTickets.push(row);
    return { body: row, status: 201, replayStatus: 200 };
  },
);

const setTicketStatus = post(
  "/maintenance-tickets/:id/status",
  MaintenanceTicketStatusInputSchema,
  null,
  (ctx, input) => {
    const rows = mockDb.maintenanceTickets;
    const { index, row } = locate(rows, ctx);
    const { status, assignedToStaffProfileId: assignee, resolutionNote } = input;
    if (!validMaintenanceTransition(row.status, status)) throw new ApiFailure("conflict");
    if (assignee != null && !activeStaff(ctx.tenantId, ctx.today).some(({ id }) => id === assignee))
      invalid("assignedToStaffProfileId");
    const assignedToStaffProfileId =
      status === "assigned" ? (assignee ?? null) : row.assignedToStaffProfileId;
    if (status !== "on_hold" && assignedToStaffProfileId === null) throw new ApiFailure("conflict");
    const updated = MaintenanceTicketSchema.parse({
      ...row,
      status,
      assignedToStaffProfileId,
      resolvedAt: status === "resolved" ? ctx.at : row.resolvedAt,
      resolutionNote: status === "resolved" ? resolutionNote : row.resolutionNote,
      updatedAt: ctx.at,
    });
    rows[index] = updated;
    return { body: updated };
  },
);

const decideTriage = post(
  "/maintenance-ai-triages/:id/decision",
  MaintenanceTriageDecisionInputSchema,
  null,
  (ctx, input) => {
    const triages = mockDb.maintenanceAiTriages;
    const tickets = mockDb.maintenanceTickets;
    const { index, row } = locate(triages, ctx);
    const { index: ticketIndex, row: ticket } = locate(tickets, { ...ctx, id: row.ticketId });
    if (row.decision !== "pending" || ticket.status === "resolved" || ticket.status === "closed")
      throw new ApiFailure("conflict");
    const updated = MaintenanceAiTriageSchema.parse({
      ...row,
      ...input,
      finalCategory: input.finalCategory ?? null,
      finalPriority: input.finalPriority ?? null,
      decidedByStaffProfileId: ctx.staffId,
      decidedAt: ctx.at,
    });
    if (input.decision !== "rejected") {
      tickets[ticketIndex] = MaintenanceTicketSchema.parse({
        ...ticket,
        category: input.finalCategory ?? row.suggestedCategory,
        priority: input.finalPriority ?? row.suggestedPriority,
        updatedAt: ctx.at,
      });
    }
    triages[index] = updated;
    return { body: updated };
  },
);

export const m59WriteHandlers = [
  requestBooking,
  decideBooking,
  cancelBooking,
  raiseTicket,
  setTicketStatus,
  decideTriage,
];
