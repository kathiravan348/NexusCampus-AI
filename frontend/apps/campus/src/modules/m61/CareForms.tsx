import {
  AllergenTagSchema,
  AllergySeveritySchema,
  ImmunisationSourceSchema,
  InjuryLevelSchema,
  type AllergenTag,
  type Allergy,
  type AllergyInput,
  type AllergySeverity,
  type AllergyUpdateInput,
  type ImmunisationSource,
  type InjuryLevel,
} from "@nexus/contracts";
import {
  formatDateTime,
  isPseudoLocale,
  SOURCE_LOCALE,
  useText,
  type MessageKey,
} from "@nexus/i18n";
import {
  useAddAllergy,
  useAddImmunisation,
  useClinicVisits,
  useReportHealthIncident,
  useUpdateAllergy,
} from "@nexus/services";
import { Checkbox, Input, Select, Textarea } from "@nexus/ui-core";
import { useMemo, useState, type FormEvent } from "react";
import { useRuntime } from "../../app/TenantRuntime";
import { camel } from "../m38/SupportPlanList";
import {
  localDateInZone,
  localInputNow,
  m61ErrorKey,
  m61FieldPaths,
  useCampusOptions,
  useLearnerPickerData,
  validateAllergy,
  validateImmunisation,
  validateIncident,
} from "./actionError";
import { M61FormFooter, OnlineCareModal } from "./DoseForm";

type Notice = (key: MessageKey) => void;

function AllergyFields({
  allergy,
  onClose,
  onNotice,
}: {
  readonly allergy?: Allergy;
  readonly onClose: () => void;
  readonly onNotice: Notice;
}) {
  const t = useText();
  const { byId: learners } = useLearnerPickerData();
  const add = useAddAllergy();
  const update = useUpdateAllergy();
  const [f, setF] = useState({
    learnerId: allergy?.learnerId ?? "",
    allergen: allergy?.allergen ?? "",
    severity: (allergy?.severity ?? "mild") as AllergySeverity,
    tags: (allergy?.allergenTags ?? []) as readonly AllergenTag[],
    reaction: allergy?.reaction ?? "",
  });
  const [errors, setErrors] = useState<Partial<Record<"learnerId" | "allergen", MessageKey>>>({});
  const [submitError, setSubmitError] = useState<MessageKey | null>(null);
  const isEdit = allergy !== undefined;
  const blocked = f.severity === "anaphylaxis";

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (blocked) return;
    const res = validateAllergy(isEdit, f);
    if (!res.ok) {
      setErrors(res.fields);
      return setSubmitError(res.form ?? null);
    }
    setErrors({});
    setSubmitError(null);
    try {
      if (isEdit) {
        await update.mutateAsync({ allergyId: allergy.id, input: res.data as AllergyUpdateInput });
        onClose();
        onNotice("m61.allergy.updated");
      } else {
        await add.mutateAsync(res.data as AllergyInput);
        onClose();
        onNotice("m61.allergy.added");
      }
    } catch (err) {
      const paths = m61FieldPaths(err);
      if (paths.has("learnerId")) setErrors({ learnerId: "m61.allergy.learnerRequired" });
      else if (paths.has("allergen")) setErrors({ allergen: "m61.allergy.allergenRequired" });
      else setSubmitError(m61ErrorKey(err));
    }
  }

  return (
    <form noValidate onSubmit={(e) => void onSubmit(e)} className="space-y-3">
      {!isEdit && (
        <Select
          label={t("m61.allergy.learner")}
          placeholder={t("m61.allergy.learnerPlaceholder")}
          options={learners}
          value={f.learnerId}
          required
          className="min-h-11"
          onChange={(e) => {
            setF((p) => ({ ...p, learnerId: e.target.value }));
            setErrors((p) => ({ ...p, learnerId: undefined }));
          }}
          {...(errors.learnerId ? { error: t(errors.learnerId) } : {})}
        />
      )}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Input
          label={t("m61.allergy.allergenLabel")}
          value={f.allergen}
          required
          maxLength={80}
          className="min-h-11"
          onChange={(e) => {
            setF((p) => ({ ...p, allergen: e.target.value }));
            setErrors((p) => ({ ...p, allergen: undefined }));
          }}
          {...(errors.allergen ? { error: t(errors.allergen) } : {})}
        />
        <Select
          label={t("m61.allergy.severityLabel")}
          options={AllergySeveritySchema.options.map((v) => ({
            value: v,
            label: t(`m61.allergy.severity.${camel(v)}`),
          }))}
          value={f.severity}
          className="min-h-11"
          onChange={(e) => setF((p) => ({ ...p, severity: e.target.value as AllergySeverity }))}
        />
      </div>
      {blocked && (
        <p role="alert" className="text-body-sm text-warning-text">
          {t("m61.allergy.anaphylaxisPlanNote")}
        </p>
      )}
      <fieldset className="space-y-2">
        <legend className="text-body-sm font-medium text-text-primary">
          {t("m61.allergy.tagsLabel")}
        </legend>
        <div className="grid grid-cols-2 gap-1 sm:grid-cols-3">
          {AllergenTagSchema.options.map((tag) => (
            <Checkbox
              key={tag}
              label={t(`m61.allergy.tag.${camel(tag)}`)}
              checked={f.tags.includes(tag)}
              onCheckedChange={(c) =>
                setF((p) => ({
                  ...p,
                  tags: c ? [...p.tags, tag] : p.tags.filter((x) => x !== tag),
                }))
              }
            />
          ))}
        </div>
      </fieldset>
      <Textarea
        label={t("m61.allergy.reactionLabel")}
        value={f.reaction}
        maxLength={300}
        onChange={(e) => setF((p) => ({ ...p, reaction: e.target.value }))}
      />
      <M61FormFooter
        pending={add.isPending || update.isPending}
        submitKey={isEdit ? "common.save" : "m61.allergy.addAction"}
        submitDisabled={blocked}
        error={submitError}
        onClose={onClose}
      />
    </form>
  );
}

/** Online-only modal to add or edit a learner allergy (`m61.health.record`). */
export function AllergyFormModal({
  allergy,
  onNotice,
}: {
  readonly allergy?: Allergy;
  readonly onNotice: Notice;
}) {
  const isEdit = allergy !== undefined;
  return (
    <OnlineCareModal
      labelKey={isEdit ? "m61.allergy.editAction" : "m61.allergy.addAction"}
      titleKey={isEdit ? "m61.allergy.editTitle" : "m61.allergy.addTitle"}
      descKey="m61.allergy.description"
      variant={isEdit ? "secondary" : "primary"}
    >
      {(close) => (
        <AllergyFields {...(allergy ? { allergy } : {})} onClose={close} onNotice={onNotice} />
      )}
    </OnlineCareModal>
  );
}

function ImmunisationFields({
  onClose,
  onNotice,
}: {
  readonly onClose: () => void;
  readonly onNotice: Notice;
}) {
  const t = useText();
  const { timeZone } = useRuntime();
  const { byId: learners } = useLearnerPickerData();
  const add = useAddImmunisation();
  const today = localDateInZone(timeZone);
  const [f, setF] = useState({
    learnerId: "",
    vaccine: "",
    doseNumber: "1",
    givenOn: today,
    source: "clinic" as ImmunisationSource,
  });
  const [errors, setErrors] = useState<
    Partial<Record<"learnerId" | "vaccine" | "doseNumber" | "givenOn", MessageKey>>
  >({});
  const [submitError, setSubmitError] = useState<MessageKey | null>(null);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const res = validateImmunisation(today, f);
    if (!res.ok) {
      setErrors(res.fields);
      return setSubmitError(res.form ?? null);
    }
    setErrors({});
    setSubmitError(null);
    try {
      await add.mutateAsync(res.data);
      onClose();
      onNotice("m61.immunisation.added");
    } catch (err) {
      if (m61FieldPaths(err).has("givenOn"))
        setErrors({ givenOn: "m61.immunisation.givenOnInvalid" });
      else setSubmitError(m61ErrorKey(err));
    }
  }

  return (
    <form noValidate onSubmit={(e) => void onSubmit(e)} className="space-y-3">
      <Select
        label={t("m61.allergy.learner")}
        placeholder={t("m61.allergy.learnerPlaceholder")}
        options={learners}
        value={f.learnerId}
        required
        className="min-h-11"
        onChange={(e) => {
          setF((p) => ({ ...p, learnerId: e.target.value }));
          setErrors((p) => ({ ...p, learnerId: undefined }));
        }}
        {...(errors.learnerId ? { error: t(errors.learnerId) } : {})}
      />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Input
          label={t("m61.immunisation.vaccineLabel")}
          value={f.vaccine}
          required
          maxLength={80}
          className="min-h-11"
          onChange={(e) => {
            setF((p) => ({ ...p, vaccine: e.target.value }));
            setErrors((p) => ({ ...p, vaccine: undefined }));
          }}
          {...(errors.vaccine ? { error: t(errors.vaccine) } : {})}
        />
        <Input
          type="number"
          min={1}
          max={10}
          label={t("m61.immunisation.doseNumberLabel")}
          value={f.doseNumber}
          required
          className="min-h-11"
          onChange={(e) => {
            setF((p) => ({ ...p, doseNumber: e.target.value }));
            setErrors((p) => ({ ...p, doseNumber: undefined }));
          }}
          {...(errors.doseNumber ? { error: t(errors.doseNumber) } : {})}
        />
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Input
          type="date"
          label={t("m61.immunisation.givenOnLabel")}
          value={f.givenOn}
          required
          className="min-h-11"
          onChange={(e) => {
            setF((p) => ({ ...p, givenOn: e.target.value }));
            setErrors((p) => ({ ...p, givenOn: undefined }));
          }}
          {...(errors.givenOn ? { error: t(errors.givenOn) } : {})}
        />
        <Select
          label={t("m61.immunisation.sourceLabel")}
          options={ImmunisationSourceSchema.options.map((v) => ({
            value: v,
            label: t(`m61.immunisation.source.${camel(v)}`),
          }))}
          value={f.source}
          className="min-h-11"
          onChange={(e) => setF((p) => ({ ...p, source: e.target.value as ImmunisationSource }))}
        />
      </div>
      <M61FormFooter
        pending={add.isPending}
        submitKey="m61.immunisation.addAction"
        error={submitError}
        onClose={onClose}
      />
    </form>
  );
}

/** Online-only modal to add an immunisation record (`m61.health.record`). */
export function ImmunisationFormModal({ onNotice }: { readonly onNotice: Notice }) {
  return (
    <OnlineCareModal
      labelKey="m61.immunisation.addAction"
      titleKey="m61.immunisation.addTitle"
      descKey="m61.immunisation.description"
    >
      {(close) => <ImmunisationFields onClose={close} onNotice={onNotice} />}
    </OnlineCareModal>
  );
}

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
  const { byId: learners, roleProfileById } = useLearnerPickerData();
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
  const selectedProfile = roleProfileById.get(f.learnerId);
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
        <Select
          label={t("m61.allergy.learner")}
          placeholder={t("m61.allergy.learnerPlaceholder")}
          options={learners}
          value={f.learnerId}
          required
          className="min-h-11"
          onChange={(e) => {
            setF((p) => ({ ...p, learnerId: e.target.value, clinicVisitId: "" }));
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
