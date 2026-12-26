import {
  ReaderLinkInputSchema,
  DoorRetentionSchema,
  DoorRetentionInputSchema,
  type DoorRetentionInput,
  ReaderLinkSchema,
  ReaderScanSchema,
  ReaderCandidateSchema,
  pageSchema,
  type ReaderLinkInput,
} from "@nexus/contracts";
import { queryKeys } from "../keys";
import { useScopedQuery, NO_PERSIST } from "../query";
import { useOnlineWrite } from "./online-write";
const people = pageSchema(ReaderCandidateSchema),
  links = pageSchema(ReaderLinkSchema),
  scans = pageSchema(ReaderScanSchema);
export function useReaderCandidates(page: number) {
  return useScopedQuery(
    (s) => [...queryKeys.m80.reader(s, "people"), page],
    (c, signal) => c.get("/attendance-reader-people", people, { page, pageSize: 100 }, { signal }),
    true,
    NO_PERSIST,
  );
}
export function useReaderLinks(page: number) {
  return useScopedQuery(
    (s) => [...queryKeys.m80.reader(s, "links"), page],
    (c, signal) => c.get("/attendance-reader-links", links, { page, pageSize: 50 }, { signal }),
    true,
    NO_PERSIST,
  );
}
export function useReaderScans(page: number) {
  return useScopedQuery(
    (s) => [...queryKeys.m80.reader(s, "scans"), page],
    (c, signal) => c.get("/attendance-reader-scans", scans, { page, pageSize: 50 }, { signal }),
    true,
    NO_PERSIST,
  );
}
export function useLinkReader() {
  return useOnlineWrite(
    "POST",
    (body: ReaderLinkInput) => ({
      path: "/attendance-reader-links",
      body: ReaderLinkInputSchema.parse(body),
    }),
    ReaderLinkSchema,
    [(s) => queryKeys.m80.reader(s, "links")],
  );
}

export function useDoorRetention() {
  const query = useScopedQuery(
    (s) => queryKeys.m80.reader(s, "retention"),
    (c, signal) => c.get("/door-retention", DoorRetentionSchema, undefined, { signal }),
    true,
    NO_PERSIST,
  );
  const save = useOnlineWrite(
    "POST",
    (body: DoorRetentionInput) => ({
      path: "/door-retention",
      body: DoorRetentionInputSchema.parse(body),
    }),
    DoorRetentionSchema,
    [
      (s) => queryKeys.m80.reader(s, "retention"),
      (s) => queryKeys.m80.accessEvents(s, null).slice(0, -1),
    ],
  );
  return { query, save };
}
