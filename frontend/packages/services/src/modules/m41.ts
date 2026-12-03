import {
  CatalogueCourseSchema,
  ClassSessionSchema,
  LevelExamSchema,
  PAGE_SIZE_MAX,
  PackPurchaseSchema,
  PracticeFeedbackSchema,
  SessionBookingSchema,
  SessionPackSchema,
  pageSchema,
  type BookingCancelInput,
  type PackPurchaseInput,
  type SessionBooking,
  type SessionBookingInput,
} from "@nexus/contracts";
import { useMutation, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { queryKeys, type KeyScope } from "../keys";
import { idempotencyHeaders, useOutboxMutation } from "../mutation";
import { useScopedQuery, useServices } from "../query";
import { useSession } from "../session";

const all = { pageSize: PAGE_SIZE_MAX };
const CatalogueCoursePage = pageSchema(CatalogueCourseSchema);
const SessionPackPage = pageSchema(SessionPackSchema);
const PackPurchasePage = pageSchema(PackPurchaseSchema);
const ClassSessionPage = pageSchema(ClassSessionSchema);
const SessionBookingPage = pageSchema(SessionBookingSchema);
const LevelExamPage = pageSchema(LevelExamSchema);
const PracticeFeedbackPage = pageSchema(PracticeFeedbackSchema);

export function useCatalogueCourses() {
  return useScopedQuery(
    (s) => queryKeys.m41.catalogueCourses(s),
    (c, signal) => c.get("/catalogue-courses", CatalogueCoursePage, all, { signal }),
  );
}

export function useSessionPacks() {
  return useScopedQuery(
    (s) => queryKeys.m41.sessionPacks(s),
    (c, signal) => c.get("/session-packs", SessionPackPage, all, { signal }),
  );
}

export function usePackPurchases(learnerId: string | null = null) {
  const query = learnerId === null ? all : { ...all, learnerId };
  return useScopedQuery(
    (s) => queryKeys.m41.packPurchases(s, learnerId),
    (c, signal) => c.get("/pack-purchases", PackPurchasePage, query, { signal }),
  );
}

export function useClassSessions(from: string | null = null, to: string | null = null) {
  const query = {
    ...all,
    ...(from !== null ? { from } : {}),
    ...(to !== null ? { to } : {}),
  };
  return useScopedQuery(
    (s) => queryKeys.m41.classSessions(s, from, to),
    (c, signal) => c.get("/class-sessions", ClassSessionPage, query, { signal }),
  );
}

export function useSessionBookings(sessionId: string | null = null) {
  const query = sessionId === null ? all : { ...all, sessionId };
  return useScopedQuery(
    (s) => queryKeys.m41.sessionBookings(s, sessionId),
    (c, signal) => c.get("/session-bookings", SessionBookingPage, query, { signal }),
  );
}

export function useLevelExams(learnerId: string | null = null) {
  const query = learnerId === null ? all : { ...all, learnerId };
  return useScopedQuery(
    (s) => queryKeys.m41.levelExams(s, learnerId),
    (c, signal) => c.get("/level-exams", LevelExamPage, query, { signal }),
  );
}

export function usePracticeFeedback(learnerId: string | null = null) {
  const query = learnerId === null ? all : { ...all, learnerId };
  return useScopedQuery(
    (s) => queryKeys.m41.practiceFeedback(s, learnerId),
    (c, signal) => c.get("/practice-feedback", PracticeFeedbackPage, query, { signal }),
  );
}

/** Pack purchases, class sessions and bookings share these prefixes, whatever the filter. */
function refreshM41(qc: QueryClient, scope: KeyScope) {
  return Promise.all([
    qc.invalidateQueries({ queryKey: queryKeys.m41.packPurchases(scope, null).slice(0, -1) }),
    qc.invalidateQueries({ queryKey: queryKeys.m41.classSessions(scope, null, null).slice(0, -2) }),
    qc.invalidateQueries({ queryKey: queryKeys.m41.sessionBookings(scope, null).slice(0, -1) }),
  ]);
}

/** Books a class session via the L2 outbox (NEX-309, D108); the same `clientId` never books twice. */
export function useBookSession() {
  const { session } = useSession();
  const qc = useQueryClient();

  return useOutboxMutation<SessionBookingInput, SessionBooking>({
    moduleId: "M41",
    operation: "booking.create",
    mergeRule: "append-only",
    send: async (client, body, idempotencyKey) => {
      const booking = await client.send("POST", "/session-bookings", body, SessionBookingSchema, {
        headers: idempotencyHeaders(idempotencyKey),
      });
      if (session) await refreshM41(qc, session);
      return booking;
    },
  });
}

/** Staff writes that need a connection (NEX-309): a new `Idempotency-Key` per call. */
function useM41Write<Input, Result>(
  send: (
    client: ReturnType<typeof useServices>["client"],
    input: Input,
    options: { headers: ReturnType<typeof idempotencyHeaders> },
  ) => Promise<Result>,
) {
  const { client, scope } = useServices();
  const qc = useQueryClient();
  return useMutation({
    networkMode: "always",
    retry: false,
    mutationFn: async (input: Input) => {
      if (!scope) throw new Error("Sign in before writing");
      if (typeof navigator !== "undefined" && navigator.onLine === false) {
        throw new Error("Connect to save");
      }
      const result = await send(client, input, {
        headers: idempotencyHeaders(globalThis.crypto.randomUUID()),
      });
      await refreshM41(qc, scope);
      return result;
    },
  });
}

export function useRecordPackPurchase() {
  return useM41Write((client, input: PackPurchaseInput, options) =>
    client.send("POST", "/pack-purchases", input, PackPurchaseSchema, options),
  );
}

export function useCancelBooking() {
  return useM41Write(
    (client, { bookingId, input }: { bookingId: string; input: BookingCancelInput }, options) =>
      client.send(
        "POST",
        `/session-bookings/${encodeURIComponent(bookingId)}/cancel`,
        input,
        SessionBookingSchema,
        options,
      ),
  );
}
