import {
  LiveJoinSchema,
  LiveRecordingSchema,
  LiveSessionSchema,
  LiveSummarySchema,
  PAGE_SIZE_MAX,
  pageSchema,
  type LiveSessionInput,
} from "@nexus/contracts";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { queryKeys } from "../keys";
import { idempotencyHeaders } from "../mutation";
import { useScopedQuery, useServices } from "../query";

const all = { pageSize: PAGE_SIZE_MAX };
const LiveSessionPage = pageSchema(LiveSessionSchema);
const LiveJoinPage = pageSchema(LiveJoinSchema);
const LiveRecordingPage = pageSchema(LiveRecordingSchema);

export function useLiveSessions(courseSpaceId: string | null = null) {
  const query = courseSpaceId === null ? all : { ...all, courseSpaceId };
  return useScopedQuery(
    (s) => queryKeys.m36.liveSessions(s, courseSpaceId),
    (c, signal) => c.get("/live-sessions", LiveSessionPage, query, { signal }),
  );
}

export function useLiveSession(sessionId: string | null) {
  const path = `/live-sessions/${encodeURIComponent(sessionId ?? "")}`;
  return useScopedQuery(
    (s) => queryKeys.m36.liveSession(s, sessionId),
    (c, signal) => c.get(path, LiveSessionSchema, undefined, { signal }),
    sessionId !== null,
  );
}

export function useLiveJoins(sessionId: string | null) {
  const path = `/live-sessions/${encodeURIComponent(sessionId ?? "")}/joins`;
  return useScopedQuery(
    (s) => queryKeys.m36.liveJoins(s, sessionId),
    (c, signal) => c.get(path, LiveJoinPage, all, { signal }),
    sessionId !== null,
  );
}

export function useLiveRecordings(sessionId: string | null) {
  const path = `/live-sessions/${encodeURIComponent(sessionId ?? "")}/recordings`;
  return useScopedQuery(
    (s) => queryKeys.m36.liveRecordings(s, sessionId),
    (c, signal) => c.get(path, LiveRecordingPage, all, { signal }),
    sessionId !== null,
  );
}

export function useLiveSummary(sessionId: string | null) {
  const path = `/live-sessions/${encodeURIComponent(sessionId ?? "")}/summary`;
  return useScopedQuery(
    (s) => queryKeys.m36.liveSummary(s, sessionId),
    (c, signal) => c.get(path, LiveSummarySchema, undefined, { signal }),
    sessionId !== null,
  );
}

function requireOnline() {
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    throw new Error("Connect to save");
  }
}

export function useScheduleLiveSession() {
  const { client, scope } = useServices();
  const qc = useQueryClient();
  return useMutation({
    networkMode: "always",
    mutationFn: async ({ input }: { input: LiveSessionInput }) => {
      if (!scope) throw new Error("Sign in before writing");
      requireOnline();
      const session = await client.send("POST", "/live-sessions", input, LiveSessionSchema, {
        headers: idempotencyHeaders(globalThis.crypto.randomUUID()),
      });
      const spaceIds = new Set([input.courseSpaceId, null]);
      await Promise.all(
        [...spaceIds].map((spaceId) =>
          qc.invalidateQueries({ queryKey: queryKeys.m36.liveSessions(scope, spaceId) }),
        ),
      );
      return session;
    },
  });
}

export function usePublishLiveSummary() {
  const { client, scope } = useServices();
  const qc = useQueryClient();
  return useMutation({
    networkMode: "always",
    mutationFn: async ({ sessionId }: { sessionId: string }) => {
      if (!scope) throw new Error("Sign in before writing");
      requireOnline();
      const summary = await client.send(
        "POST",
        `/live-sessions/${encodeURIComponent(sessionId)}/summary/publish`,
        undefined,
        LiveSummarySchema,
        { headers: idempotencyHeaders(globalThis.crypto.randomUUID()) },
      );
      await qc.invalidateQueries({ queryKey: queryKeys.m36.liveSummary(scope, sessionId) });
      return summary;
    },
  });
}
