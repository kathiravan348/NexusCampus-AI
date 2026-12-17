import type { GateRestriction } from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import { useGateRestrictions } from "@nexus/services";
import { Badge, EmptyState, Switch } from "@nexus/ui-core";
import { useState } from "react";
import { camel, useCalendarDate } from "../m38/SupportPlanList";
import { TimeQueryState } from "../m49/StaffPicker";
import { card } from "./PassesTab";

/** Gate restrictions (M60): who the gate must stop and limits on who may collect a learner. */
export function RestrictionsTab() {
  const t = useText();
  const [activeOnly, setActiveOnly] = useState(true);
  const restrictions = useGateRestrictions(activeOnly ? { active: true } : {});

  return (
    <section className="space-y-3">
      <h2 className="text-section-title font-semibold">{t("m60.tab.restrictions")}</h2>
      <Switch
        label={t("m60.restriction.activeOnly")}
        checked={activeOnly}
        onCheckedChange={setActiveOnly}
      />
      {!restrictions.data ? (
        <TimeQueryState query={restrictions} />
      ) : restrictions.data.items.length === 0 ? (
        <EmptyState title={t("common.empty")} />
      ) : (
        <ul aria-label={t("m60.tab.restrictions")} className="grid gap-2 sm:grid-cols-2">
          {restrictions.data.items.map((row) => (
            <RestrictionCard key={row.id} restriction={row} />
          ))}
        </ul>
      )}
    </section>
  );
}

function RestrictionCard({ restriction }: { readonly restriction: GateRestriction }) {
  const t = useText();
  const date = useCalendarDate();
  const today = new Date().toISOString().slice(0, 10);
  const ended = restriction.activeTo !== null && restriction.activeTo < today;

  return (
    <li className={card}>
      <h3 className="font-semibold">{restriction.subjectName}</h3>
      <div className="flex flex-wrap gap-2">
        <Badge>{t(`m60.restriction.kind.${camel(restriction.kind)}`)}</Badge>
        {ended && <Badge>{t("m60.restriction.ended")}</Badge>}
      </div>
      <p>{restriction.note}</p>
      <p className="text-body-sm">
        {restriction.activeTo === null
          ? t("m60.restriction.from", { from: date(restriction.activeFrom) })
          : t("m60.restriction.period", {
              from: date(restriction.activeFrom),
              to: date(restriction.activeTo),
            })}
      </p>
    </li>
  );
}
