import { useText } from "@nexus/i18n";
import { useCoverFairnessRules, useCoverLoads } from "@nexus/services";
import { Badge, EmptyState, Input } from "@nexus/ui-core";
import { useState } from "react";
import { useCalendarDate } from "../m38/SupportPlanList";
import { TimeQueryState, useM49StaffName } from "../m49/StaffPicker";

function weekStart(date: string): string {
  const day = new Date(`${date}T00:00:00Z`);
  day.setUTCDate(day.getUTCDate() - ((day.getUTCDay() + 6) % 7));
  return day.toISOString().slice(0, 10);
}

export function LoadsTab({ date }: { readonly date: string }) {
  const t = useText();
  const staffName = useM49StaffName();
  const dateText = useCalendarDate();
  const initialWeek = weekStart(date);
  const [week, setWeek] = useState(initialWeek);
  const loads = useCoverLoads(week || initialWeek);
  const rules = useCoverFairnessRules();

  return (
    <div className="space-y-5">
      <section className="space-y-3" aria-labelledby="m51-loads">
        <h2 id="m51-loads" className="text-section-title font-semibold text-text-primary">
          {t("m51.loads.title")}
        </h2>
        <Input
          type="date"
          label={t("m51.loads.week")}
          value={week}
          onChange={(event) => {
            const value = event.target.value;
            setWeek(value ? weekStart(value) : "");
          }}
          className="min-h-11"
          containerClassName="max-w-sm"
        />
        {!week ? (
          <EmptyState title={t("m51.loads.chooseWeek")} />
        ) : !loads.data ? (
          <TimeQueryState query={loads} />
        ) : loads.data.items.length === 0 ? (
          <EmptyState title={t("m51.loads.empty")} />
        ) : (
          <ul className="space-y-2">
            {loads.data.items.map((load, index) => (
              <li
                key={load.staffProfileId}
                className="space-y-1 rounded-lg border border-border-default bg-bg-surface p-4"
              >
                <h3 className="break-words font-semibold text-text-primary">
                  {staffName(load.staffProfileId, index)}
                </h3>
                <p className="text-body-sm text-text-secondary">
                  {t("m51.loads.total", { covers: load.covers, minutes: load.minutes })}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className="space-y-3" aria-labelledby="m51-rules">
        <h2 id="m51-rules" className="text-section-title font-semibold text-text-primary">
          {t("m51.rules.title")}
        </h2>
        {!rules.data ? (
          <TimeQueryState query={rules} />
        ) : rules.data.items.length === 0 ? (
          <EmptyState title={t("m51.rules.empty")} />
        ) : (
          <ul className="space-y-2">
            {rules.data.items.map((rule) => (
              <li
                key={rule.id}
                className="space-y-2 rounded-lg border border-border-default bg-bg-surface p-4"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <p className="font-semibold text-text-primary">
                    {t("m51.rules.effective", { date: dateText(rule.effectiveFrom) })}
                  </p>
                  <Badge tone={rule.active ? "success" : "neutral"}>
                    {t(rule.active ? "m51.rules.active" : "m51.rules.inactive")}
                  </Badge>
                </div>
                <ul className="space-y-1 text-body-sm text-text-secondary">
                  <li>{t("m51.rules.perWeek", { count: rule.maxCoversPerWeek })}</li>
                  <li>{t("m51.rules.perDay", { count: rule.maxCoversPerDay })}</li>
                  <li>{t("m51.rules.protected", { count: rule.protectedFreePeriodsPerDay })}</li>
                </ul>
                {rule.excludeStaffProfileIds.length > 0 && (
                  <div className="space-y-1 text-body-sm text-text-secondary">
                    <p className="font-semibold">{t("m51.rules.excluded")}</p>
                    <ul className="list-disc ps-5">
                      {rule.excludeStaffProfileIds.map((id, index) => (
                        <li key={id} className="break-words">
                          {staffName(id, index)}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
