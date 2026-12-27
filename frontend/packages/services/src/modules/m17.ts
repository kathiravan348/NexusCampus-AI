import {
  type AttendancePaperInput,
  AttendancePaperSchema,
  type AttendanceSessionInput,
  AttendanceMarkSchema,
  AttendanceRosterEntrySchema,
  AttendanceSessionSchema,
  LeaveRequestSchema,
  PAGE_SIZE_MAX,
  pageSchema,
  type AttendanceMark,
  type AttendanceMarkInput,
  type LearnerLeaveDecision,
  type LeaveRequestInput,
  type Page,
} from "@nexus/contracts";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiRequestError } from "../client";
import { queryKeys, type KeyScope } from "../keys";
import { idempotencyHeaders, useOutboxMutation } from "../mutation";
import { collectPages } from "../pages";
import { useScopedQuery } from "../query";
import { useOnlineWrite } from "./online-write";
import { useSession } from "../session";

const all = { pageSize: PAGE_SIZE_MAX };
const SessionPage = pageSchema(AttendanceSessionSchema);
const AttendanceMarkPage = pageSchema(AttendanceMarkSchema);
const LeaveRequestPage = pageSchema(LeaveRequestSchema);

const RosterPage = pageSchema(AttendanceRosterEntrySchema);

export function useAttendanceSessions(classGroupId: string | null = null, enabled = true) {
  return useScopedQuery(
    (s) => queryKeys.m17.attendanceSessions(s, classGroupId),
    (c, signal) =>
      collectPages((page) =>
        c.get("/attendance-sessions", SessionPage, { ...all, page, classGroupId }, { signal }),
      ),
    enabled,
  );
}

export function useAttendanceMarks(sessionId: string | null) {
  return useScopedQuery(
    (s) => queryKeys.m17.attendanceMarks(s, sessionId),
    (c, signal) =>
      collectPages((page) =>
        c.get(
          `/attendance-sessions/${encodeURIComponent(sessionId ?? "")}/marks`,
          AttendanceMarkPage,
          { ...all, page },
          { signal },
        ),
      ),
    sessionId !== null,
  );
}

/** Leave requests in reach: all, those waiting for a decision, or the newest of the others. */
export function useLeaveRequests(waiting: boolean | null = null, enabled = true) {
  return useScopedQuery(
    (s) => queryKeys.m17.leaveRequests(s, waiting),
    (c, signal) => {
      const read = (page: number) =>
        c.get("/leave-requests", LeaveRequestPage, { ...all, page, waiting }, { signal });
      return waiting === false ? read(1) : collectPages(read);
    },
    enabled,
  );
}

const leaveChanged = [
  (s: KeyScope) => queryKeys.m17.leaveRequests(s, null).slice(0, -1),
  queryKeys.m28.attention,
  queryKeys.m28.children,
];
const leavePath = (id: string, action: string) =>
  `/leave-requests/${encodeURIComponent(id)}/${action}`;

export function useAskForLeave() {
  return useOnlineWrite(
    "POST",
    (body: LeaveRequestInput) => ({ path: "/leave-requests", body }),
    LeaveRequestSchema,
    leaveChanged,
  );
}

export function useWithdrawLeave() {
  return useOnlineWrite(
    "POST",
    (id: string) => ({ path: leavePath(id, "cancel") }),
    LeaveRequestSchema,
    leaveChanged,
  );
}

export function useDecideLearnerLeave() {
  return useOnlineWrite(
    "POST",
    ({ id, decision }: { id: string } & LearnerLeaveDecision) => ({
      path: leavePath(id, "decision"),
      body: { decision },
    }),
    LeaveRequestSchema,
    leaveChanged,
  );
}

export function useAttendanceRoster(sessionId: string | null) {
  return useScopedQuery(
    (s) => queryKeys.m17.attendanceRoster(s, sessionId),
    (c, signal) =>
      collectPages((page) =>
        c.get(
          `/attendance-sessions/${encodeURIComponent(sessionId ?? "")}/roster`,
          RosterPage,
          { ...all, page },
          { signal },
        ),
      ),
    sessionId !== null,
  );
}

interface MarkWrite extends KeyScope {
  sessionId: string;
  clientId: string;
  input: AttendanceMarkInput;
}

interface LocalMark extends MarkWrite {
  state: "saving" | "queued" | "failed";
}

function pendingKey(scope: KeyScope, sessionId: string | null) {
  return [...queryKeys.m17.attendanceMarks(scope, sessionId), "pending"];
}

export function useSaveAttendanceMark(sessionId: string | null) {
  const { session } = useSession();
  const qc = useQueryClient();
  const pending = useQuery<LocalMark[]>({
    queryKey: session ? pendingKey(session, sessionId) : ["signed-out", "attendance-pending"],
    queryFn: () => [],
    enabled: false,
    gcTime: Infinity,
  });
  const mutation = useOutboxMutation<MarkWrite, AttendanceMark>({
    moduleId: "M17",
    operation: "attendance.mark",
    mergeRule: "append-only",
    priority: "high",
    send: async (client, write, idempotencyKey) => {
      // Replay the session stored with the write, even if another roll call is now open.
      if (!session || session.tenantId !== write.tenantId || session.userId !== write.userId) {
        throw new Error("Attendance account changed");
      }
      const local = pendingKey(write, write.sessionId);
      let mark: AttendanceMark;
      try {
        mark = await client.send(
          "POST",
          `/attendance-sessions/${encodeURIComponent(write.sessionId)}/marks`,
          write.input,
          AttendanceMarkSchema,
          { headers: idempotencyHeaders(idempotencyKey) },
        );
      } catch (error) {
        if (
          error instanceof ApiRequestError &&
          error.status >= 400 &&
          error.status < 500 &&
          error.status !== 429
        ) {
          qc.setQueryData<LocalMark[]>(local, (rows) =>
            rows?.map((row) =>
              row.clientId === write.clientId ? { ...row, state: "failed" } : row,
            ),
          );
        }
        throw error;
      }
      const key = queryKeys.m17.attendanceMarks(write, write.sessionId);
      if (qc.getQueryData(key)) {
        await qc.cancelQueries({ queryKey: key, exact: true });
        qc.setQueryData<Page<AttendanceMark>>(key, (previous) => {
          if (!previous || previous.items.some((item) => item.id === mark.id)) return previous;
          return { ...previous, items: [...previous.items, mark], total: previous.total + 1 };
        });
      } else {
        await qc.invalidateQueries({ queryKey: key, exact: true });
      }
      qc.setQueryData<LocalMark[]>(local, (rows) =>
        rows?.filter((row) => row.clientId !== write.clientId),
      );
      return mark;
    },
  });
  async function saveMark(input: AttendanceMarkInput) {
    if (!session || !sessionId) throw new Error("Attendance session required");
    const write = {
      tenantId: session.tenantId,
      userId: session.userId,
      sessionId,
      clientId: crypto.randomUUID(),
      input,
    };
    const key = pendingKey(session, sessionId);
    qc.setQueryData<LocalMark[]>(key, (rows) => [
      ...(rows ?? []).filter(
        (row) => row.state !== "failed" || row.input.learnerId !== input.learnerId,
      ),
      { ...write, state: "saving" },
    ]);
    try {
      const result = await mutation.mutateAsync(write);
      if (result.queued) {
        // A fast reconnect may already have replayed and removed this write.
        qc.setQueryData<LocalMark[]>(key, (rows) =>
          rows?.map((row) =>
            row.clientId === write.clientId && row.state === "saving"
              ? { ...row, state: "queued" }
              : row,
          ),
        );
      }
      return result;
    } catch (error) {
      qc.setQueryData<LocalMark[]>(key, (rows) =>
        rows?.filter((row) => row.clientId !== write.clientId),
      );
      throw error;
    }
  }
  const rows = pending.data ?? [];
  return {
    saveMark,
    hasUnsyncedMarks: rows.length > 0,
    pendingMarks: rows.filter((row) => row.state === "queued"),
    replayFailed: rows.some((row) => row.state === "failed"),
  };
}

export function useWriteAttendanceSession() {
  return useOnlineWrite(
    "POST",
    (input: AttendanceSessionInput | { id: string; action: "submit" | "lock" }) =>
      "id" in input
        ? { path: "/attendance-sessions/" + encodeURIComponent(input.id) + "/" + input.action }
        : { path: "/attendance-sessions", body: input },
    AttendanceSessionSchema,
    [(s) => queryKeys.m17.attendanceSessions(s, null).slice(0, -1)],
  );
}

/** Fresh, authorised and audited each time; never cached on the device (NEX-805). */
export function useAttendancePaper() {
  return useOnlineWrite(
    "POST",
    (body: AttendancePaperInput) => ({ path: "/attendance-papers", body }),
    AttendancePaperSchema,
    [],
  );
}
