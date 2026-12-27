import { InjuryLevelSchema, type InjuryLevel } from "@nexus/contracts";
import {
  formatDateTime,
  isPseudoLocale,
  SOURCE_LOCALE,
  useText,
  type MessageKey,
} from "@nexus/i18n";
import { useClinicVisits, useReportHealthIncident } from "@nexus/services";
import { Input, Select, Textarea } from "@nexus/ui-core";
import { useMemo, useState, type FormEvent } from "react";
import { useRuntime } from "../../app/TenantRuntime";
import { camel } from "../m38/SupportPlanList";
import { m61ErrorKey, m61FieldPaths, useCampusOptions } from "./actionError";
import { M61FormFooter, OnlineCareModal } from "./FormParts";
import { localInputNow, validateIncident } from "./validation";
import { LearnerField } from "../../app/PersonField";

type Notice = (key: MessageKey) => void;

function IncidentFields({
  onClose,
  onNotice,
}: {
  readonly onClose: () => void;
  readonly onNotice: Notice;
}) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const { firstId, options: campusOptions } = useCampusOptions();
  const visits = useClinicVisits({ patientKind: "learner" });
  const report = useReportHealthIncident();
  const [f, setF] = useState({
    campusId: firstId,
    learnerId: "",
    occurredAt: localInputNow(),
    place: "",
    injury: "minor" as InjuryLevel,
    guardianNotifiedAt: "",
    clinicVisitId: "",
    description: "",
  });
  const [errors, setErrors] = useState<
    Partial<
      Record<
        "campusId" | "learnerId" | "occurredAt" | "place" | "description" | "guardianNotifiedAt",
        MessageKey
      >
    >
  >({});
  const [submitError, setSubmitError] = useState<MessageKey | null>(null);

  const effectiveCampusId = f.campusId || firstId;
  const [selectedProfile, setSelectedProfile] = useState<string | null>(null);
  const visitOptions = useMemo(() => {
    const matching = selectedProfile
      ? (visits.data?.items ?? []).filter((v) => v.patientRefId === selectedProfile)
      : [];
    return [
      { value: "", label: t("m61.incident.noVisit") },
      ...matching.map((v) => ({
        value: v.id,
        label: formatDateTime(v.arrivedAt, { locale: safeLocale, timeZone }),
      })),
    ];
  }, [safeLocale, selectedProfile, t, timeZone, visits.data]);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const res = validateIncident({ ...f, campusId: effectiveCampusId });
    if (!res.ok) {
      setErrors(res.fields);
      return setSubmitError(res.form ?? null);
    }
    setErrors({});
    setSubmitError(null);
    try {
      await report.mutateAsync(res.data);
      onClose();
      onNotice("m61.incident.reported");
    } catch (err) {
      if (m61FieldPaths(err).has("guardianNotifiedAt"))
        setErrors({ guardianNotifiedAt: "m61.visit.guardianNoticeRequired" });
      else setSubmitError(m61ErrorKey(err));
    }
  }

  return (
    <form noValidate onSubmit={(e) => void onSubmit(e)} className="space-y-3">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Select
          label={t("m61.visit.campus")}
          options={campusOptions}
          value={effectiveCampusId}
          required
          className="min-h-11"
          onChange={(e) => setF((p) => ({ ...p, campusId: e.target.value }))}
          {...(errors.campusId ? { error: t(errors.campusId) } : {})}
        />
        <LearnerField
          label={t("m61.allergy.learner")}
          placeholder={t("m61.allergy.learnerPlaceholder")}
          value={f.learnerId}
          required
          className="min-h-11"
          onChange={(id, learner) => {
            setSelectedProfile(learner?.roleProfileId ?? null);
            setF((p) => ({ ...p, learnerId: id, clinicVisitId: "" }));
            setErrors((p) => ({ ...p, learnerId: undefined }));
          }}
          {...(errors.learnerId ? { error: t(errors.learnerId) } : {})}
        />
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Input
          type="datetime-local"
          label={t("m61.incident.occurredAtLabel")}
          value={f.occurredAt}
          required
          className="min-h-11"
          onChange={(e) => setF((p) => ({ ...p, occurredAt: e.target.value }))}
          {...(errors.occurredAt ? { error: t(errors.occurredAt) } : {})}
        />
        <Input
          label={t("m61.incident.placeLabel")}
          value={f.place}
          required
          maxLength={100}
          className="min-h-11"
          onChange={(e) => {
            setF((p) => ({ ...p, place: e.target.value }));
            setErrors((p) => ({ ...p, place: undefined }));
          }}
          {...(errors.place ? { error: t(errors.place) } : {})}
        />
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Select
          label={t("m61.incident.injuryLabel")}
          options={InjuryLevelSchema.options.map((v) => ({
            value: v,
            label: t(`m61.incident.injury.${camel(v)}`),
          }))}
          value={f.injury}
          className="min-h-11"
          onChange={(e) => {
            setF((p) => ({ ...p, injury: e.target.value as InjuryLevel }));
            setErrors((p) => ({ ...p, guardianNotifiedAt: undefined }));
          }}
        />
        <Input
          type="datetime-local"
          label={t("m61.visit.guardianNotifiedLabel")}
          value={f.guardianNotifiedAt}
          required={f.injury !== "none"}
          className="min-h-11"
          onChange={(e) => {
            setF((p) => ({ ...p, guardianNotifiedAt: e.target.value }));
            setErrors((p) => ({ ...p, guardianNotifiedAt: undefined }));
          }}
          {...(errors.guardianNotifiedAt ? { error: t(errors.guardianNotifiedAt) } : {})}
        />
      </div>
      <Select
        label={t("m61.incident.visitLabel")}
        options={visitOptions}
        value={f.clinicVisitId}
        className="min-h-11"
        onChange={(e) => setF((p) => ({ ...p, clinicVisitId: e.target.value }))}
      />
      <Textarea
        label={t("m61.incident.descriptionLabel")}
        value={f.description}
        required
        maxLength={2000}
        onChange={(e) => {
          setF((p) => ({ ...p, description: e.target.value }));
          setErrors((p) => ({ ...p, description: undefined }));
        }}
        {...(errors.description ? { error: t(errors.description) } : {})}
      />
      <M61FormFooter
        pending={report.isPending}
        submitKey="m61.incident.reportAction"
        error={submitError}
        onClose={onClose}
      />
    </form>
  );
}

/** Online-only modal to report a health incident (`m61.health.record`). */
export function IncidentFormModal({ onNotice }: { readonly onNotice: Notice }) {
  return (
    <OnlineCareModal
      labelKey="m61.incident.reportAction"
      titleKey="m61.incident.reportTitle"
      descKey="m61.incident.descriptionText"
    >
      {(close) => <IncidentFields onClose={close} onNotice={onNotice} />}
    </OnlineCareModal>
  );
}
