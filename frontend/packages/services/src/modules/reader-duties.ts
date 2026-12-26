import {
  pageSchema,
  ReaderDutySchema,
  DutyChangeSchema,
  DutySummarySchema,
  type DutyChange,
} from "@nexus/contracts";
import { queryKeys } from "../keys";
import { useScopedQuery, NO_PERSIST } from "../query";
import { useOnlineWrite } from "./online-write";
const schema = pageSchema(ReaderDutySchema);
export function useReaderDuties(page: number) {
  const query = useScopedQuery(
    (s) => [...queryKeys.m80.reader(s, "duties"), page],
    (c, signal) => c.get("/reader-duties", schema, { page, pageSize: 10 }, { signal }),
    true,
    NO_PERSIST,
  );
  const save = useOnlineWrite(
    "POST",
    (body: DutyChange) => ({ path: "/reader-duties", body: DutyChangeSchema.parse(body) }),
    DutySummarySchema,
    [(s) => queryKeys.m80.reader(s, "duties")],
  );
  return { query, save };
}
