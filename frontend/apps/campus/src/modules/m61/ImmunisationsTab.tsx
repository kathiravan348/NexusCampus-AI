import type { Immunisation } from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import { useImmunisations } from "@nexus/services";
import { Badge, EmptyState } from "@nexus/ui-core";
import { camel, useCalendarDate } from "../m38/SupportPlanList";
import { TimeQueryState } from "../m49/StaffPicker";
import { usePatientName } from "./usePatientName";
import { card } from "./VisitsTab";

/** Learner immunisation records (M61, `m61.health.read`). */
export function ImmunisationsTab() {
  const t = useText();
  const immunisations = useImmunisations();

  return (
    <section className="space-y-3">
      <h2 className="text-section-title font-semibold">{t("m61.tab.immunisations")}</h2>
      {!immunisations.data ? (
        <TimeQueryState query={immunisations} />
      ) : immunisations.data.items.length === 0 ? (
        <EmptyState title={t("common.empty")} />
      ) : (
        <ul aria-label={t("m61.tab.immunisations")} className="grid gap-2 sm:grid-cols-2">
          {immunisations.data.items.map((item) => (
            <ImmunisationCard key={item.id} item={item} />
          ))}
        </ul>
      )}
    </section>
  );
}

function ImmunisationCard({ item }: { readonly item: Immunisation }) {
  const t = useText();
  const date = useCalendarDate();
  const learner = usePatientName("learner", item.learnerId);

  return (
    <li className={card}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold text-text-primary">{item.vaccine}</h3>
        <Badge>{t(`m61.immunisation.source.${camel(item.source)}`)}</Badge>
      </div>
      <p className="text-body-sm text-text-secondary">{learner}</p>
      <p className="text-body-sm">{t("m61.immunisation.dose", { number: item.doseNumber })}</p>
      <p className="text-body-sm text-text-secondary">
        {t("m61.immunisation.givenOn", { date: date(item.givenOn) })}
      </p>
      {item.evidenceFileId !== null && (
        <div className="pt-1">
          <Badge tone="info">{t("m61.immunisation.evidenceOnFile")}</Badge>
        </div>
      )}
    </li>
  );
}
