import { pageSchema, ReaderTrialSchema } from "@nexus/contracts";
import { queryKeys } from "../keys";
import { useScopedQuery, NO_PERSIST } from "../query";
const schema = pageSchema(ReaderTrialSchema);
export function useReaderTrial(deviceId: string, first: string, page: number) {
  return useScopedQuery(
    (s) => [...queryKeys.m80.reader(s, "trial"), deviceId, first, page],
    (c, signal) =>
      c.get("/reader-trial", schema, { deviceId, first, page, pageSize: 25 }, { signal }),
    !!first,
    NO_PERSIST,
  );
}
