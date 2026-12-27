import {
  CampusCardSchema,
  InternshipSchema,
  LIST_IDS_MAX,
  LibraryCopySchema,
  PlacementApplicationSchema,
  VisitorPassSchema,
  pageSchema,
  type Page,
} from "@nexus/contracts";
import { useMemo } from "react";
import type { QueryKey } from "@tanstack/react-query";
import type { Parser } from "../client";
import { queryKeys, type KeyScope } from "../keys";
import { useScopedQuery } from "../query";
import { inParts, useIds, type Ids } from "./find";

/* Rows that another list points at, asked for by id (NEX-922): a list of 25 loans needs 25 copies, not all of them. */

function useRowsByIds<T extends { readonly id: string }>(
  ids: Ids,
  key: (scope: KeyScope, wanted: unknown) => QueryKey,
  path: string,
  schema: Parser<Page<T>>,
  enabled: boolean,
): ReadonlyMap<string, T> {
  const wanted = useIds(ids);
  const { data } = useScopedQuery<T[]>(
    (s) => key(s, { ids: wanted }),
    (c, signal) =>
      inParts(wanted, (part) =>
        c.get(path, schema, { ids: part.join(","), pageSize: LIST_IDS_MAX }, { signal }),
      ),
    enabled && wanted.length > 0,
    undefined,
    { keepPrevious: true },
  );
  return useMemo(() => new Map((data ?? []).map((row) => [row.id, row])), [data]);
}

const CardPage = pageSchema(CampusCardSchema);
export const useCampusCardsByIds = (ids: Ids, enabled = true) =>
  useRowsByIds(ids, queryKeys.m56.campusCards, "/campus-cards", CardPage, enabled);

const PassPage = pageSchema(VisitorPassSchema);
export const useVisitorPassesByIds = (ids: Ids, enabled = true) =>
  useRowsByIds(ids, queryKeys.m60.visitorPasses, "/visitor-passes", PassPage, enabled);

const InternshipPage = pageSchema(InternshipSchema);
export const useInternshipsByIds = (ids: Ids, enabled = true) =>
  useRowsByIds(ids, queryKeys.m68.internships, "/internships", InternshipPage, enabled);

const ApplicationPage = pageSchema(PlacementApplicationSchema);
export const usePlacementApplicationsByIds = (ids: Ids, enabled = true) =>
  useRowsByIds(
    ids,
    queryKeys.m67.placementApplications,
    "/placement-applications",
    ApplicationPage,
    enabled,
  );

const CopyPage = pageSchema(LibraryCopySchema);
export const useLibraryCopiesByIds = (ids: Ids, enabled = true) =>
  useRowsByIds(ids, queryKeys.m39.libraryCopies, "/library-copies", CopyPage, enabled);
