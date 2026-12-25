import type { PickupDesk } from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import { useBusPickups, useChangePickup } from "@nexus/services";
import { Button } from "@nexus/ui-core";
import { useState } from "react";
import { useOnline } from "../../app/RouteGuard";
export function PickupChanges({ desk }: { readonly desk: PickupDesk }) {
  const t = useText(),
    online = useOnline();
  const [page, setPage] = useState(1);
  const state = useBusPickups(desk, online, page);
  const save = useChangePickup(desk);
  if (!online || state.isError)
    return (
      <p role="alert">
        {t(desk === "family" ? (online ? "common.error" : "common.offline") : "m52.pickup.call")}
      </p>
    );
  if (!state.data || !state.isFetchedAfterMount) return <p role="status">{t("common.loading")}</p>;
  const { items, pageSize, total } = state.data;
  if (!total && page === 1) return desk === "school" ? <p>{t("common.empty")}</p> : null;
  return (
    <section className="space-y-2" aria-live="polite">
      <h3 className="font-semibold">{t("m52.pickup.title")}</h3>
      {items.map((row) => {
        const done =
          desk === "family" ? row.requested : desk === "school" ? row.approved : row[desk];
        return (
          <article
            key={JSON.stringify([row.tripId, row.learnerId])}
            className="space-y-2 rounded-md border p-3"
          >
            <h4 className="break-words">
              {row.name} — {row.route}
            </h4>
            {row.requested && (
              <p>{t(row.approved ? "m52.pickup.approved" : "m52.pickup.pending")}</p>
            )}
            {row.approved && (
              <>
                <p>{t(row.bus ? "m52.pickup.busSeen" : "m52.pickup.busWaiting")}</p>
                <p>{t(row.gate ? "m52.pickup.gateSeen" : "m52.pickup.gateWaiting")}</p>
              </>
            )}
            {desk !== "family" && (row.boarded || (row.approved && (!row.bus || !row.gate))) && (
              <p role="alert">{t("m52.pickup.call")}</p>
            )}
            {!done && (
              <Button
                disabled={save.isPending}
                onClick={() => save.mutate({ tripId: row.tripId, learnerId: row.learnerId })}
              >
                {t(`m52.pickup.${desk}`)}
              </Button>
            )}
          </article>
        );
      })}
      {save.isError && <p role="alert">{t("common.error")}</p>}
      {page > 1 && <Button onClick={() => setPage(page - 1)}>{t("common.previousPage")}</Button>}
      {page * pageSize < total && (
        <Button onClick={() => setPage(page + 1)}>{t("common.nextPage")}</Button>
      )}
    </section>
  );
}
