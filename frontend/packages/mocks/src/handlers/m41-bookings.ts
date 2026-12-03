import {
  BookingCancelInputSchema,
  PackPurchaseInputSchema,
  PackPurchaseSchema,
  SessionBookingInputSchema,
  SessionBookingSchema,
  type PackPurchase,
  type SessionBooking,
} from "@nexus/contracts";
import { HttpResponse, http } from "msw";
import {
  ApiFailure,
  apiError,
  entitled,
  failureResponse,
  ofTenant,
  readViewer,
  tenantDate,
  type Viewer,
} from "../context";
import { mockDb } from "../db";
import { applyScenario, readScenario } from "../scenarios";
import { API_BASE, found } from "./route";

/**
 * M41 staff writes (NEX-309, D108): record a pack purchase, book a class session (offline outbox, L2) and cancel a
 * booking. Staff only: learners and families have no M41 write permission. M41 never takes a payment: a paid pack
 * names an existing M18 fee invoice of that learner, paid through M18 with the demo provider (D87 rule 1).
 */

const READ = "m41.course.read";
const MANAGE = "m41.booking.manage";
const INVALID_FIELD = "Invalid session course field";
const DAY_MS = 24 * 60 * 60 * 1000;
/** A learner who cancels at least this long before the start gets the session back (demo window, D108). */
const LEARNER_CANCEL_WINDOW_MS = DAY_MS;
const UNUSABLE_INVOICE = new Set(["draft", "void", "written_off"]);
const HOLDS_SEAT = new Set<SessionBooking["status"]>(["booked", "attended"]);

type Profile = (typeof mockDb.roleProfiles)[number];
type WriteRow = PackPurchase | SessionBooking;
const writeKeys = new WeakMap<WriteRow, Set<string>>();

interface WriteContext {
  viewer: Viewer;
  now: Date;
  today: string;
  raw: unknown;
  key: () => string;
}

function isActiveStaff(row: Profile, personId: string, today: string): boolean {
  return (
    row.kind === "staff" &&
    row.personId === personId &&
    row.status === "active" &&
    row.effectiveFrom <= today &&
    (row.effectiveTo === null || row.effectiveTo >= today)
  );
}

function invalid(paths: readonly string[]): Response {
  const details = paths.map((path) => ({ path: path || "body", message: INVALID_FIELD }));
  return apiError(422, "invalid_request", details);
}

const issuePaths = (error: { issues: readonly { path: readonly PropertyKey[] }[] }) =>
  error.issues.map((issue) => issue.path.join("."));

/** Swaps `previous` for `next` in its table and keeps (and adds) its replay keys. */
function replace<T extends WriteRow>(rows: T[], previous: T, next: T, key?: string): T {
  const keys = writeKeys.get(previous) ?? new Set<string>();
  if (key !== undefined) keys.add(key);
  writeKeys.set(next, keys);
  rows[rows.indexOf(previous)] = next;
  return next;
}

function addDays(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

async function writeM41(
  request: Request,
  action: (ctx: WriteContext) => Response,
): Promise<Response> {
  const early = await applyScenario(readScenario(request));
  if (early) return early;

  try {
    const viewer = readViewer(request);
    if (!entitled(viewer.tenantId, "M41")) throw new ApiFailure("module_disabled");
    if (!viewer.permissions.has(READ)) throw new ApiFailure("forbidden");
    const now = new Date();
    const today = tenantDate(viewer.tenantId, now);
    const staff = ofTenant(mockDb.roleProfiles, viewer.tenantId).some((row) =>
      isActiveStaff(row, viewer.personId, today),
    );
    if (!viewer.permissions.has(MANAGE) || !staff) throw new ApiFailure("forbidden");

    const key = () => {
      const value = request.headers.get("Idempotency-Key")?.trim();
      if (!value) {
        throw new ApiFailure("invalid_request", [
          { path: "Idempotency-Key", message: "Idempotency-Key is required" },
        ]);
      }
      return JSON.stringify([viewer.tenantId, viewer.userId, new URL(request.url).pathname, value]);
    };
    const raw: unknown = await request.json().catch(() => undefined);
    return action({ viewer, now, today, raw, key });
  } catch (error) {
    if (error instanceof ApiFailure) return failureResponse(error);
    throw error;
  }
}

const inTenant = <T extends { id: string; tenantId: string }>(
  ctx: WriteContext,
  rows: readonly T[],
  id: unknown,
): T => found(ofTenant(rows, ctx.viewer.tenantId).find((row) => row.id === id));

function recordPurchase(ctx: WriteContext): Response {
  const key = ctx.key();
  const saved = mockDb.packPurchases.find((row) => writeKeys.get(row)?.has(key));
  if (saved) return HttpResponse.json(saved);

  const parsed = PackPurchaseInputSchema.safeParse(ctx.raw);
  if (!parsed.success) return invalid(issuePaths(parsed.error));
  const input = parsed.data;
  const pack = inTenant(ctx, mockDb.sessionPacks, input.packId);
  const learner = inTenant(ctx, mockDb.learners, input.learnerId);
  const invoice =
    input.feeInvoiceId === null ? null : inTenant(ctx, mockDb.feeInvoices, input.feeInvoiceId);

  const packOf = (packId: string) => mockDb.sessionPacks.find((row) => row.id === packId);
  const secondTrial =
    pack.trial &&
    ofTenant(mockDb.packPurchases, ctx.viewer.tenantId).some((row) => {
      const other = packOf(row.packId);
      return (
        row.learnerId === learner.id && other?.trial === true && other.courseId === pack.courseId
      );
    });
  if (!pack.active || secondTrial) throw new ApiFailure("conflict");

  const invoiceOk =
    pack.price === 0
      ? invoice === null
      : invoice !== null &&
        invoice.learnerId === learner.id &&
        invoice.currency === pack.currency &&
        !UNUSABLE_INVOICE.has(invoice.status) &&
        !mockDb.packPurchases.some((row) => row.feeInvoiceId === invoice.id);
  if (!invoiceOk) return invalid(["feeInvoiceId"]);

  const purchase = PackPurchaseSchema.parse({
    id: `ppu-${globalThis.crypto.randomUUID()}`,
    tenantId: ctx.viewer.tenantId,
    packId: pack.id,
    learnerId: learner.id,
    purchasedAt: ctx.now.toISOString(),
    expiresOn: addDays(ctx.today, pack.validityDays),
    sessionsTotal: pack.sessions,
    sessionsUsed: 0,
    feeInvoiceId: invoice?.id ?? null,
    status: "active",
  });
  writeKeys.set(purchase, new Set([key]));
  mockDb.packPurchases.push(purchase);
  return HttpResponse.json(purchase, { status: 201 });
}

function bookSession(ctx: WriteContext): Response {
  const key = ctx.key();
  const tenantId = ctx.viewer.tenantId;
  const saved = mockDb.sessionBookings.find(
    (row) =>
      writeKeys.get(row)?.has(key) ||
      (row.tenantId === tenantId &&
        typeof ctx.raw === "object" &&
        ctx.raw !== null &&
        "clientId" in ctx.raw &&
        row.clientId === ctx.raw.clientId),
  );
  if (saved) return HttpResponse.json(saved);

  const parsed = SessionBookingInputSchema.safeParse(ctx.raw);
  if (!parsed.success) return invalid(issuePaths(parsed.error));
  const input = parsed.data;
  const session = inTenant(ctx, mockDb.classSessions, input.sessionId);
  const learner = inTenant(ctx, mockDb.learners, input.learnerId);
  const purchase = inTenant(ctx, mockDb.packPurchases, input.purchaseId);
  const missed =
    input.makeUpForBookingId === null
      ? null
      : inTenant(ctx, mockDb.sessionBookings, input.makeUpForBookingId);
  const pack = mockDb.sessionPacks.find((row) => row.id === purchase.packId);
  const bookings = ofTenant(mockDb.sessionBookings, tenantId);

  const seats = bookings.filter(
    (row) => row.sessionId === session.id && HOLDS_SEAT.has(row.status),
  );
  const sessionOk =
    session.status === "scheduled" &&
    Date.parse(session.startsAt) > ctx.now.getTime() &&
    seats.length < session.capacity &&
    !seats.some((row) => row.learnerId === learner.id && row.status === "booked");
  const purchaseOk =
    purchase.learnerId === learner.id &&
    purchase.status === "active" &&
    purchase.expiresOn >= ctx.today &&
    pack !== undefined &&
    pack.courseId === session.courseId &&
    pack.trial === (session.kind === "trial");
  const missedSession = missed && mockDb.classSessions.find((row) => row.id === missed.sessionId);
  const makeUpOk =
    missed === null ||
    (missed.learnerId === learner.id &&
      (missed.status === "no_show" || missed.status === "cancelled_by_institution") &&
      missedSession?.courseId === session.courseId &&
      !bookings.some((row) => row.makeUpForBookingId === missed.id && HOLDS_SEAT.has(row.status)));
  if (!sessionOk || !purchaseOk || !makeUpOk) throw new ApiFailure("conflict");

  const deducts = missed === null;
  if (deducts) {
    const used = purchase.sessionsUsed + 1;
    const status = used === purchase.sessionsTotal ? "exhausted" : "active";
    replace(
      mockDb.packPurchases,
      purchase,
      PackPurchaseSchema.parse({ ...purchase, sessionsUsed: used, status }),
    );
  }
  const booking = SessionBookingSchema.parse({
    ...input,
    id: `sbk-${globalThis.crypto.randomUUID()}`,
    tenantId,
    status: "booked",
    deductsSession: deducts,
    bookedAt: ctx.now.toISOString(),
  });
  writeKeys.set(booking, new Set([key]));
  mockDb.sessionBookings.push(booking);
  return HttpResponse.json(booking, { status: 201 });
}

function cancelBooking(ctx: WriteContext, bookingId: unknown): Response {
  const booking = inTenant(ctx, mockDb.sessionBookings, bookingId);
  const key = ctx.key();
  if (writeKeys.get(booking)?.has(key)) return HttpResponse.json(booking);

  const parsed = BookingCancelInputSchema.safeParse(ctx.raw);
  if (!parsed.success) return invalid(issuePaths(parsed.error));
  const session = found(mockDb.classSessions.find((row) => row.id === booking.sessionId));
  const startsIn = Date.parse(session.startsAt) - ctx.now.getTime();
  if (booking.status !== "booked" || startsIn <= 0) throw new ApiFailure("conflict");

  const byInstitution = parsed.data.by === "institution";
  const returned =
    booking.deductsSession && (byInstitution || startsIn >= LEARNER_CANCEL_WINDOW_MS);
  if (returned) {
    const purchase = found(mockDb.packPurchases.find((row) => row.id === booking.purchaseId));
    const status = purchase.status === "exhausted" ? "active" : purchase.status;
    replace(
      mockDb.packPurchases,
      purchase,
      PackPurchaseSchema.parse({ ...purchase, sessionsUsed: purchase.sessionsUsed - 1, status }),
    );
  }
  const cancelled = SessionBookingSchema.parse({
    ...booking,
    status: byInstitution ? "cancelled_by_institution" : "cancelled_by_learner",
    deductsSession: returned ? false : booking.deductsSession,
  });
  return HttpResponse.json(replace(mockDb.sessionBookings, booking, cancelled, key));
}

export const m41BookingHandlers = [
  http.post(`*${API_BASE}/pack-purchases`, ({ request }) => writeM41(request, recordPurchase)),
  http.post(`*${API_BASE}/session-bookings`, ({ request }) => writeM41(request, bookSession)),
  http.post(`*${API_BASE}/session-bookings/:id/cancel`, ({ request, params }) =>
    writeM41(request, (ctx) => cancelBooking(ctx, params["id"])),
  ),
];
