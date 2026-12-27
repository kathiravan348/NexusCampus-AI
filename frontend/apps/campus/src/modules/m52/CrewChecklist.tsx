import type { BusRosterData, CrewInput } from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useChecklist, useDispatch, useDispatchInbox } from "@nexus/services";
import { Button, EmptyState } from "@nexus/ui-core";
import { useEffect, useState } from "react";
import { RecorderLink } from "../../app/RecorderLink";
import { useOnline } from "../../app/RouteGuard";
import { TimeQueryState } from "../m49/StaffPicker";
import { m52ErrorKey } from "./actionError";
const items = ["brakes", "doors", "kit"] as const;

export function CrewChecklist({ trip }: { readonly trip: BusRosterData }) {
  const t = useText();
  const online = useOnline();
  const [flags, set] = useState({ brakes: false, doors: false, kit: false });
  const [status, show] = useState<MessageKey>();
  const [sent, remember] = useState<CrewInput>();
  const check = useChecklist();
  const sos = useDispatch();
  const body = (kind: CrewInput["kind"]): CrewInput => ({
    ...flags,
    tripId: trip.id,
    vehicleId: trip.vehicleId,
    at: new Date().toISOString(),
    clientId: crypto.randomUUID(),
    kind,
  });
  return (
    <div className="space-y-3 rounded-md border p-3">
      <ol className="list-decimal ps-5">
        {trip.stops.map((name, i) => (
          <li key={i}>{name}</li>
        ))}
      </ol>
      {!trip.running && (
        <>
          <p>{t("m52.crew.hint")}</p>
          {items.map((key) => (
            <label key={key} className="flex min-h-11 items-center gap-2">
              <input
                type="checkbox"
                checked={flags[key]}
                onChange={(e) => {
                  set({ ...flags, [key]: e.target.checked });
                  show(undefined);
                }}
              />
              {t(`m52.crew.${key}`)}
            </label>
          ))}
          <Button
            disabled={check.isPending}
            onClick={async () => {
              try {
                const result = await check.mutateAsync(body("check"));
                show(
                  result.queued
                    ? "m52.scan.queued"
                    : result.data.kind === "ready"
                      ? "m52.crew.ready"
                      : "m52.crew.defect",
                );
              } catch (error) {
                show(m52ErrorKey(error, { allowOffline: true }));
              }
            }}
          >
            {t("m52.crew.check")}
          </Button>
          <p role="status">{status && t(status)}</p>
        </>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <Button
          disabled={!online || sos.isPending}
          onClick={() => {
            const report = sent ?? body("sos");
            remember(report);
            sos.mutate(report);
          }}
        >
          {t(sent ? "m52.crew.refresh" : "m52.crew.sos")}
        </Button>
        {trip.dispatchPhone && (
          <a className="underline" href={"tel:" + trip.dispatchPhone}>
            {t("m52.crew.call")}
          </a>
        )}
      </div>
      {(!online || sos.isError) && <p role="alert">{t("m52.crew.failed")}</p>}
      {sos.data && (
        <p role="status">{t(sos.data.acknowledged ? "m52.crew.ack" : "m52.crew.warning")}</p>
      )}
    </div>
  );
}
export function DispatchInbox() {
  const t = useText();
  const online = useOnline();
  const query = useDispatchInbox();
  const action = useDispatch();
  const { refetch } = query;
  useEffect(() => {
    if (!online) return;
    const timer = setInterval(() => void refetch(), 15000);
    return () => clearInterval(timer);
  }, [online, refetch]);
  if (query.isError || !query.data) return <TimeQueryState query={query} />;
  return (
    <div className="space-y-3" aria-live="polite">
      <Button disabled={!online} onClick={() => void refetch()}>
        {t("m52.crew.refresh")}
      </Button>
      {!query.data.items.length && <EmptyState title={t("common.empty")} />}
      {action.isError && <p role="alert">{t(m52ErrorKey(action.error))}</p>}
      {query.data.items.map((row) => (
        <article key={row.id} className="rounded-md border p-3">
          <h3>
            {row.route} — {row.plate}
          </h3>
          <p>{t(row.kind === "sos" ? "m52.crew.emergency" : "m52.crew.defect")}</p>
          {row.kind === "defect" &&
            items.map((key, i) => (
              <label className="block" key={key}>
                <input type="checkbox" disabled checked={Boolean(row.checks & (1 << i))} />
                {t(`m52.crew.${key}`)}
              </label>
            ))}
          <Button disabled={!online || action.isPending} onClick={() => action.mutate(row.id)}>
            {t("m52.crew.take")}
          </Button>
          {row.kind === "sos" && <RecorderLink />}
        </article>
      ))}
    </div>
  );
}
