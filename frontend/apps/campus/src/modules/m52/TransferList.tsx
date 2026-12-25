import { useBusManifest, useConfirmTransfer, useReplaceBus } from "@nexus/services";
import { Button } from "@nexus/ui-core";
import { useText } from "@nexus/i18n";
import { useEffect, useState } from "react";
import { useOnline } from "../../app/RouteGuard";
import { m52ErrorKey } from "./actionError";
export function TransferList({
  id,
  manager = false,
}: {
  readonly id: string;
  readonly manager?: boolean;
}) {
  const online = useOnline(),
    t = useText();
  const query = useBusManifest(id, manager);
  const replace = useReplaceBus(id);
  const confirm = useConfirmTransfer();
  const [pending, setPending] = useState<string[]>([]);
  const { refetch } = query;
  useEffect(() => {
    if (!online) return;
    const timer = setInterval(() => void refetch(), 15000);
    return () => clearInterval(timer);
  }, [online, refetch]);
  if (query.isError) return <p role="alert">{t("common.error")}</p>;
  if (!query.data) return <p role="status">{t("common.loading")}</p>;
  const { original, replacement, choices, riders } = query.data;
  if (!manager && !replacement) return null;
  return (
    <section className="space-y-2" aria-live="polite">
      <h4 className="font-semibold">
        {t("m52.transfer.title")} — {original}
      </h4>
      {!online && <p>{t("m52.clear.offline")}</p>}
      {manager &&
        !replacement &&
        (choices.length ? (
          <div className="flex flex-wrap gap-2">
            {choices.map((c) => (
              <Button
                key={c.id}
                disabled={!online || replace.isPending}
                onClick={() => replace.mutate(c.id)}
              >
                {t("m52.transfer.replace")} — {c.plate} · {c.driver}
              </Button>
            ))}
          </div>
        ) : (
          <p>{t("m52.transfer.none")}</p>
        ))}
      {replacement && (
        <>
          <p>
            {t("m52.transfer.new")} — {replacement}
          </p>
          <p>{t("m52.transfer.missing", { count: riders.filter((r) => !r.transferred).length })}</p>
          {riders.map((r) => (
            <div className="flex flex-wrap gap-2" key={r.id}>
              <span>{r.name}</span>
              {r.transferred ? (
                <span>{t("m52.transfer.done")}</span>
              ) : manager ? (
                <span>{t("m52.transfer.waiting")}</span>
              ) : pending.includes(r.id) ? (
                <span>{t("m52.transfer.saved")}</span>
              ) : (
                <Button
                  disabled={confirm.isPending}
                  onClick={() =>
                    confirm.mutate(
                      {
                        tripId: id,
                        learnerId: r.id,
                        at: new Date().toISOString(),
                        clientId: crypto.randomUUID(),
                      },
                      {
                        onSuccess: (res) => {
                          if (res.queued) setPending((prev) => [...prev, r.id]);
                        },
                      },
                    )
                  }
                >
                  {t("m52.transfer.confirm")}
                </Button>
              )}
            </div>
          ))}
        </>
      )}
      {(replace.isError || confirm.isError) && (
        <p role="alert">{t(m52ErrorKey(replace.error ?? confirm.error, { allowOffline: true }))}</p>
      )}
    </section>
  );
}
