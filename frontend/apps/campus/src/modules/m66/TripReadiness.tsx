import type { Trip, TripReadinessItem, TripReadinessState } from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import { useTripReadiness } from "@nexus/services";
import { Badge } from "@nexus/ui-core";
import { camel } from "../m38/SupportPlanList";
import { TimeQueryState } from "../m49/StaffPicker";

const TONE: Readonly<Record<TripReadinessState, "success" | "danger" | "warning">> = {
  done: "success",
  open: "danger",
  unchecked: "warning",
};

/**
 * One list of what is still open before a trip leaves (NEX-837). Safety items stop confirm and start on the server;
 * the others are for information. The server decides whose cost a viewer may see.
 */
export function TripReadiness({ trip }: { readonly trip: Trip }) {
  const t = useText();
  const readiness = useTripReadiness(trip.id);
  if (!readiness.data) return <TimeQueryState query={readiness} />;
  const { items, ready } = readiness.data;
  const groups = [
    { key: "m66.readiness.safety", rows: items.filter((i) => i.safety) },
    { key: "m66.readiness.other", rows: items.filter((i) => !i.safety) },
  ] as const;

  return (
    <section aria-label={t("m66.readiness.heading")} className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <h4 className="font-medium text-text-primary">{t("m66.readiness.heading")}</h4>
        <Badge tone={ready ? "success" : "danger"}>
          {t(ready ? "m66.readiness.ready" : "m66.readiness.notReady")}
        </Badge>
      </div>
      {groups.map(({ key, rows }) => (
        <div key={key} className="space-y-1">
          <p className="text-text-secondary">{t(key)}</p>
          <ul aria-label={t(key)} className="space-y-1.5">
            {rows.map((row) => (
              <ReadinessRow key={row.code} row={row} />
            ))}
          </ul>
        </div>
      ))}
    </section>
  );
}

function ReadinessRow({ row }: { readonly row: TripReadinessItem }) {
  const t = useText();
  return (
    <li className="min-w-0 space-y-1 rounded-md border border-border-default p-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-medium text-text-primary">
          {t(`m66.readiness.item.${camel(row.code)}`)}
        </span>
        <Badge tone={row.state === "open" && !row.safety ? "warning" : TONE[row.state]}>
          {t(`m66.readiness.state.${row.state}`)}
        </Badge>
      </div>
      {row.people.length > 0 ? (
        <p className="break-words text-text-secondary">
          {t("m66.readiness.people", {
            count: row.people.length,
            names: row.people.map((p) => p.name).join(", "),
          })}
        </p>
      ) : (
        row.state === "open" &&
        row.openCount !== null &&
        row.openCount > 0 && (
          <p className="text-text-secondary">
            {t("m66.readiness.openCount", { count: row.openCount })}
          </p>
        )
      )}
      {row.state === "unchecked" && (
        <p className="text-text-secondary">{t("m66.readiness.noDrivingRule")}</p>
      )}
      {row.waivedCount !== null && row.waivedCount > 0 && (
        <p className="text-text-secondary">
          {t("m66.readiness.waived", { count: row.waivedCount })}
        </p>
      )}
    </li>
  );
}
