import { AllergySeveritySchema, type Allergy, type AllergySeverity } from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useAllergies } from "@nexus/services";
import { Badge, EmptyState, Select } from "@nexus/ui-core";
import { AlertTriangle } from "lucide-react";
import { useState } from "react";
import { Pager, pageOf, usePageState } from "../../app/Pager";
import { camel } from "../m38/SupportPlanList";
import { TimeQueryState } from "../m49/StaffPicker";
import { AllergyFormModal } from "./AllergyForm";
import { HealthFileOpen } from "./HealthFileOpen";
import { usePatientName } from "./usePatientName";
import { card } from "./VisitsTab";

const SEVERITY_TONE: Readonly<Record<AllergySeverity, "neutral" | "info" | "warning" | "danger">> =
  {
    mild: "neutral",
    moderate: "info",
    severe: "warning",
    anaphylaxis: "danger",
  };

/** Structured allergies (M61, `m61.health.read`). Anaphylaxis uses danger token + icon + text. */
export function AllergiesTab() {
  const t = useText();
  const [severity, setSeverity] = useState<AllergySeverity | "">("");
  const [notice, setNotice] = useState<MessageKey | null>(null);
  const allergiesFilter = severity === "" ? {} : { severity };
  const paging = usePageState(JSON.stringify(allergiesFilter));
  const allergies = useAllergies({ ...allergiesFilter, ...pageOf(paging) });

  const options = [
    { value: "", label: t("m61.filter.allSeverities") },
    ...AllergySeveritySchema.options.map((value) => ({
      value,
      label: t(`m61.allergy.severity.${camel(value)}`),
    })),
  ];

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h2 className="text-section-title font-semibold">{t("m61.tab.allergies")}</h2>
        <AllergyFormModal onNotice={setNotice} />
      </div>
      <div aria-live="polite" aria-atomic="true">
        {notice && (
          <p role="status" className="text-body-sm text-text-primary">
            {t(notice)}
          </p>
        )}
      </div>
      <div className="max-w-xs">
        <Select
          label={t("m61.filter.severity")}
          options={options}
          value={severity}
          onChange={(event) => setSeverity(event.target.value as AllergySeverity | "")}
        />
      </div>
      {!allergies.data ? (
        <TimeQueryState query={allergies} />
      ) : allergies.data.items.length === 0 ? (
        <EmptyState title={t("common.empty")} />
      ) : (
        <ul aria-label={t("m61.tab.allergies")} className="grid gap-2 sm:grid-cols-2">
          {allergies.data.items.map((allergy) => (
            <AllergyCard key={allergy.id} allergy={allergy} onNotice={setNotice} />
          ))}
        </ul>
      )}
      <Pager state={paging} data={allergies.data} loading={allergies.isPlaceholderData} />
    </section>
  );
}

function AllergyCard({
  allergy,
  onNotice,
}: {
  readonly allergy: Allergy;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const learner = usePatientName("learner", allergy.learnerId);

  return (
    <li className={card}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold text-text-primary">{allergy.allergen}</h3>
        <Badge tone={SEVERITY_TONE[allergy.severity]}>
          <span className="inline-flex items-center gap-1">
            {allergy.severity === "anaphylaxis" && (
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            )}
            {t(`m61.allergy.severity.${camel(allergy.severity)}`)}
          </span>
        </Badge>
      </div>
      <p className="text-body-sm text-text-secondary">{learner}</p>
      {allergy.allergenTags.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {allergy.allergenTags.map((tag) => (
            <Badge key={tag}>{t(`m61.allergy.tag.${camel(tag)}`)}</Badge>
          ))}
        </div>
      )}
      {allergy.reaction && (
        <p className="text-body-sm">{t("m61.allergy.reaction", { reaction: allergy.reaction })}</p>
      )}
      <div className="flex flex-wrap items-center gap-2 pt-1">
        {allergy.emergencyPlanFileId !== null && (
          <>
            <Badge tone="info">{t("m61.allergy.planOnFile")}</Badge>
            <HealthFileOpen
              fileId={allergy.emergencyPlanFileId}
              purpose="allergy_plan"
              onNotice={onNotice}
            />
          </>
        )}
        {allergy.verifiedByStaffProfileId !== null && (
          <Badge tone="success">{t("m61.allergy.verified")}</Badge>
        )}
      </div>
      <div className="pt-1">
        <AllergyFormModal allergy={allergy} onNotice={onNotice} />
      </div>
    </li>
  );
}
