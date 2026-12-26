import { useState } from "react";
import { useText } from "@nexus/i18n";
import { useArrivalCheck } from "@nexus/services";
import { Button } from "@nexus/ui-core";
import { TimeQueryState } from "../m49/StaffPicker";
export function ArrivalCheck({
  sessionId,
  labels,
}: {
  sessionId: string;
  labels: ReadonlyMap<string, string>;
}) {
  const t = useText();
  const [page, setPage] = useState(0);
  const query = useArrivalCheck(sessionId, page || 1, page > 0);
  const data = query.data;
  return (
    <section className="space-y-2">
      <Button
        variant="secondary"
        disabled={query.isFetching || query.isPaused}
        onClick={() => {
          if (page === 1) void query.refetch();
          else setPage(1);
        }}
      >
        {t("m17.arrival.check")}
      </Button>
      {page > 0 &&
        (!data || query.isError || query.isFetching || query.isPaused ? (
          <TimeQueryState query={query} />
        ) : (
          <>
            <p>{t("m17.arrival.note")}</p>
            {!data.total && <p role="status">{t("m17.arrival.empty")}</p>}
            <ul>
              {data.items.map((item) => (
                <li key={item.learnerId}>
                  {labels.get(item.learnerId) ?? t("m17.rollCall.unnumbered")} ·{" "}
                  {t(`m17.arrival.${item.reason}`)}
                </li>
              ))}
            </ul>
            {page > 1 && (
              <Button onClick={() => setPage(page - 1)}>{t("common.previousPage")}</Button>
            )}
            {page * data.pageSize < data.total && (
              <Button onClick={() => setPage(page + 1)}>{t("common.nextPage")}</Button>
            )}
          </>
        ))}
    </section>
  );
}
