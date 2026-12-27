import {
  TimetableDraftsSchema,
  TimetablePaperSchema,
  type TimetablePrint,
  BellScheduleSchema,
  type RoomInput,
  type BellScheduleInput,
  PAGE_SIZE_MAX,
  RoomSchema,
  TeacherLoadSchema,
  TimetableSlotSchema,
  pageSchema,
  type TimetableSlot,
  type TimetableSlotInput,
} from "@nexus/contracts";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useOnlineWrite } from "./online-write";
import { queryKeys } from "../keys";
import { useScopedQuery, useServices } from "../query";
import { useSession } from "../session";

const all = { pageSize: PAGE_SIZE_MAX };
const RoomPage = pageSchema(RoomSchema);
const BellSchedulePage = pageSchema(BellScheduleSchema);
const TimetableSlotPage = pageSchema(TimetableSlotSchema);
const TeacherLoadPage = pageSchema(TeacherLoadSchema);

export function useRooms() {
  return useScopedQuery(queryKeys.m16.rooms, (c, signal) =>
    c.get("/rooms", RoomPage, all, { signal }),
  );
}

export function useBellSchedules() {
  return useScopedQuery(queryKeys.m16.bellSchedules, (c, signal) =>
    c.get("/bell-schedules", BellSchedulePage, all, { signal }),
  );
}

export function useTimetableSlots(
  classGroupId: string | null = null,
  staffProfileId: string | null = null,
  enabled = true,
) {
  return useScopedQuery(
    (s) => queryKeys.m16.timetableSlots(s, classGroupId, staffProfileId),
    (c, signal) =>
      c.get(
        "/timetable-slots",
        TimetableSlotPage,
        { ...all, classGroupId, staffProfileId },
        { signal },
      ),
    enabled,
  );
}

export function useTeacherLoad(academicYearId: string | null = null, enabled = true) {
  return useScopedQuery(
    (s) => queryKeys.m16.teacherLoad(s, academicYearId),
    (c, signal) => c.get("/teacher-load", TeacherLoadPage, { ...all, academicYearId }, { signal }),
    enabled,
  );
}

/** Creates a timetable slot (M16, L1: online save) and invalidates all M16 queries for the session. */
export function useCreateTimetableSlot() {
  const { client } = useServices();
  const { session } = useSession();
  const qc = useQueryClient();
  return useMutation<TimetableSlot, Error, TimetableSlotInput>({
    mutationFn: (body) => client.send("POST", "/timetable-slots", body, TimetableSlotSchema),
    onSuccess: async () => {
      if (!session) return;
      await qc.invalidateQueries({ queryKey: queryKeys.m16.rooms(session).slice(0, -1) });
    },
  });
}

export function useCreateRoom() {
  return useOnlineWrite("POST", (body: RoomInput) => ({ path: "/rooms", body }), RoomSchema, [
    queryKeys.m16.rooms,
  ]);
}
export function useCreateBells() {
  return useOnlineWrite(
    "POST",
    (body: BellScheduleInput) => ({ path: "/bell-schedules", body }),
    BellScheduleSchema,
    [queryKeys.m16.bellSchedules],
  );
}

const publication = (group: string) => "/timetable-publication/" + encodeURIComponent(group);
export function useDraftSlots(group: string, enabled: boolean) {
  return useScopedQuery(
    (s) => queryKeys.m16.drafts(s, group),
    (c, signal) => c.get(publication(group), TimetableDraftsSchema, {}, { signal }),
    enabled && !!group,
  );
}
export function usePublishTimetable(group: string) {
  return useOnlineWrite(
    "POST",
    (ids: string[]) => ({ path: publication(group), body: { ids } }),
    TimetableDraftsSchema,
    [(s) => queryKeys.m16.rooms(s).slice(0, -1)],
  );
}
export function useTimetablePaper() {
  return useOnlineWrite(
    "POST",
    (body: TimetablePrint) => ({ path: "/timetable-print", body }),
    TimetablePaperSchema,
    [],
  );
}
