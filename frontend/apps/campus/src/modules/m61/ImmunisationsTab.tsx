import type { Immunisation } from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useImmunisations } from "@nexus/services";
import { Badge, EmptyState } from "@nexus/ui-core";
import { useState } from "react";
import { Pager, pageOf, usePageState } from "../../app/Pager";
import { camel, useCalendarDate } from "../m38/SupportPlanList";
import { TimeQueryState } from "../m49/StaffPicker";
import { HealthFileOpen } from "./HealthFileOpen";
import { ImmunisationFormModal } from "./ImmunisationForm";
import { usePatientName } from "./usePatientName";
import { card } from "./VisitsTab";

/** Learner immunisation records (M61, `m61.health.read`). */
export function ImmunisationsTab() {
  const t = useText();
  const [notice, setNotice] = useState<MessageKey | null>(null);
  const paging = usePageState();
  const immunisations = useImmunisations(pageOf(paging));

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h2 className="text-section-title font-semibold">{t("m61.tab.immunisations")}</h2>
        <ImmunisationFormModal onNotice={setNotice} />
      </div>
      <div aria-live="polite" aria-atomic="true">
        {notice && (
          <p role="status" className="text-body-sm text-text-primary">
            {t(notice)}
          </p>
        )}
      </div>
      {!immunisations.data ? (
        <TimeQueryState query={immunisations} />
      ) : immunisations.data.items.length === 0 ? (
        <EmptyState title={t("common.empty")} />
      ) : (
        <ul aria-label={t("m61.tab.immunisations")} className="grid gap-2 sm:grid-cols-2">
          {immunisations.data.items.map((item) => (
            <ImmunisationCard key={item.id} item={item} onNotice={setNotice} />
          ))}
        </ul>
      )}
      <Pager state={paging} data={immunisations.data} loading={immunisations.isPlaceholderData} />
    </section>
  );
}

function ImmunisationCard({
  item,
  onNotice,
}: {
  readonly item: Immunisation;
  readonly onNotice: (key: MessageKey) => void;
}) {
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
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <Badge tone="info">{t("m61.immunisation.evidenceOnFile")}</Badge>
          <HealthFileOpen
            fileId={item.evidenceFileId}
            purpose="immunisation_evidence"
            onNotice={onNotice}
          />
        </div>
      )}
    </li>
  );
}
