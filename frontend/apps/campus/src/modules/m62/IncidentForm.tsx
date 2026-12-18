import {
  BehaviourIncidentInputSchema,
  BehaviourSeveritySchema,
  type BehaviourSeverity,
} from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useReportBehaviourIncident } from "@nexus/services";
import { Input, Select, Textarea } from "@nexus/ui-core";
import { useState, type FormEvent } from "react";
import { camel } from "../m38/SupportPlanList";
import { localInputNow, localInputToUtcIso } from "../m61/validation";
import { m62ErrorKey, m62FieldPaths, useM62LearnerOptions, useM62Permission } from "./actionError";
import { M62FormFooter, OnlineActionModal } from "./PointForm";

type IncidentField = "learnerIds" | "occurredAt" | "place" | "narrative" | "guardianNotifiedAt";

function LearnersCheckboxPicker({
  selected,
  error,
  onToggle,
}: {
  readonly selected: readonly string[];
  readonly error: MessageKey | undefined;
  readonly onToggle: (id: string) => void;
}) {
  const t = useText();
  const options = useM62LearnerOptions();
  return (
    <fieldset className="space-y-1.5">
      <legend className="text-body-sm font-medium text-text-primary">
        {t("m62.incident.learnersLabel")}
      </legend>
      <div className="grid max-h-40 grid-cols-1 gap-1 overflow-y-auto rounded-md border border-border-default p-2 sm:grid-cols-2">
        {options.map((opt) => {
          const checked = selected.includes(opt.value);
          return (
            <label
              key={opt.value}
              className="flex min-h-11 cursor-pointer items-center gap-2 rounded-md px-2 text-body-sm text-text-primary hover:bg-bg-raised"
            >
              <input
                type="checkbox"
                checked={checked}
                onChange={() => onToggle(opt.value)}
                disabled={!checked && selected.length >= 20}
              />
              <span>{opt.label}</span>
            </label>
          );
        })}
      </div>
      {error && (
        <p role="alert" className="text-body-sm text-danger-text">
          {t(error)}
        </p>
      )}
    </fieldset>
  );
}

function IncidentFields({
  onClose,
  onNotice,
}: {
  readonly onClose: () => void;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const report = useReportBehaviourIncident();
  const canReadLearners = useM62Permission("m13.learner.read");
  const [learnerIds, setLearnerIds] = useState<string[]>([]);
  const [rawLearnerIds, setRawLearnerIds] = useState("");
  const [occurredAt, setOccurredAt] = useState(localInputNow);
  const [place, setPlace] = useState("");
  const [severity, setSeverity] = useState<BehaviourSeverity>("low");
  const [narrative, setNarrative] = useState("");
  const [actionTaken, setActionTaken] = useState("");
  const [guardianNotifiedAt, setGuardianNotifiedAt] = useState("");
  const [errors, setErrors] = useState<Partial<Record<IncidentField, MessageKey>>>({});
  const [submitError, setSubmitError] = useState<MessageKey | null>(null);

  const clear = (k: IncidentField) => setErrors((p) => ({ ...p, [k]: undefined }));

  function toggleLearner(id: string) {
    setLearnerIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
    clear("learnerIds");
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const ids = canReadLearners
      ? learnerIds
      : [
          ...new Set(
            rawLearnerIds
              .split(",")
              .map((s) => s.trim())
              .filter(Boolean),
          ),
        ];
    const fields: Partial<Record<IncidentField, MessageKey>> = {};
    if (ids.length < 1 || ids.length > 20) fields.learnerIds = "m62.incident.learnersRequired";
    const occurredIso = localInputToUtcIso(occurredAt);
    if (!occurredIso) fields.occurredAt = "m62.incident.occurredAtInvalid";
    if (!place.trim()) fields.place = "m62.incident.placeRequired";
    if (!narrative.trim()) fields.narrative = "m62.incident.narrativeRequired";
    const notifiedIso = guardianNotifiedAt.trim() ? localInputToUtcIso(guardianNotifiedAt) : null;
    if ((severity === "high" && !notifiedIso) || (guardianNotifiedAt.trim() && !notifiedIso)) {
      fields.guardianNotifiedAt = "m62.incident.guardianNoticeRequired";
    }
    if (Object.keys(fields).length > 0) {
      setErrors(fields);
      return setSubmitError(null);
    }

    const parsed = BehaviourIncidentInputSchema.safeParse({
      learnerIds: ids,
      occurredAt: occurredIso,
      place: place.trim(),
      severity,
      narrative: narrative.trim(),
      actionTaken: actionTaken.trim() || null,
      guardianNotifiedAt: notifiedIso,
    });
    if (!parsed.success) return setSubmitError("m62.action.invalid");

    setErrors({});
    setSubmitError(null);
    try {
      await report.mutateAsync(parsed.data);
      onClose();
      onNotice("m62.incident.reported");
    } catch (err) {
      const paths = m62FieldPaths(err);
      const srv: Partial<Record<IncidentField, MessageKey>> = {};
      if (paths.has("learnerIds")) srv.learnerIds = "m62.incident.learnersRequired";
      if (paths.has("occurredAt")) srv.occurredAt = "m62.incident.occurredAtInvalid";
      if (paths.has("place")) srv.place = "m62.incident.placeRequired";
      if (paths.has("narrative")) srv.narrative = "m62.incident.narrativeRequired";
      if (paths.has("guardianNotifiedAt")) {
        srv.guardianNotifiedAt = "m62.incident.guardianNoticeRequired";
      }
      if (Object.keys(srv).length > 0) setErrors(srv);
      else setSubmitError(m62ErrorKey(err));
    }
  }

  return (
    <form noValidate onSubmit={(e) => void onSubmit(e)} className="space-y-3">
      {canReadLearners ? (
        <LearnersCheckboxPicker
          selected={learnerIds}
          error={errors.learnerIds}
          onToggle={toggleLearner}
        />
      ) : (
        <Input
          label={t("m62.incident.learnersLabel")}
          value={rawLearnerIds}
          required
          className="min-h-11"
          onChange={(e) => {
            setRawLearnerIds(e.target.value);
            clear("learnerIds");
          }}
          {...(errors.learnerIds ? { error: t(errors.learnerIds) } : {})}
        />
      )}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Input
          type="datetime-local"
          label={t("m62.incident.occurredAtLabel")}
          value={occurredAt}
          required
          className="min-h-11"
          onChange={(e) => {
            setOccurredAt(e.target.value);
            clear("occurredAt");
          }}
          {...(errors.occurredAt ? { error: t(errors.occurredAt) } : {})}
        />
        <Select
          label={t("m62.incident.severityLabel")}
          options={BehaviourSeveritySchema.options.map((v) => ({
            value: v,
            label: t(`m62.incident.severity.${camel(v)}`),
          }))}
          value={severity}
          className="min-h-11"
          onChange={(e) => {
            setSeverity(e.target.value as BehaviourSeverity);
            clear("guardianNotifiedAt");
          }}
        />
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Input
          label={t("m62.incident.placeLabel")}
          value={place}
          required
          maxLength={100}
          className="min-h-11"
          onChange={(e) => {
            setPlace(e.target.value);
            clear("place");
          }}
          {...(errors.place ? { error: t(errors.place) } : {})}
        />
        <Input
          type="datetime-local"
          label={t("m62.incident.guardianNotifiedLabel")}
          value={guardianNotifiedAt}
          required={severity === "high"}
          className="min-h-11"
          onChange={(e) => {
            setGuardianNotifiedAt(e.target.value);
            clear("guardianNotifiedAt");
          }}
          {...(errors.guardianNotifiedAt ? { error: t(errors.guardianNotifiedAt) } : {})}
        />
      </div>
      <Textarea
        label={t("m62.incident.narrativeLabel")}
        value={narrative}
        required
        maxLength={2000}
        onChange={(e) => {
          setNarrative(e.target.value);
          clear("narrative");
        }}
        {...(errors.narrative ? { error: t(errors.narrative) } : {})}
      />
      <Textarea
        label={t("m62.incident.actionTakenLabel")}
        value={actionTaken}
        maxLength={500}
        onChange={(e) => setActionTaken(e.target.value)}
      />
      <M62FormFooter
        pending={report.isPending}
        submitKey="m62.incident.reportAction"
        error={submitError}
        onClose={onClose}
      />
    </form>
  );
}

/** Online-only modal to report a behaviour incident (`m62.behaviour.record`). */
export function IncidentForm({
  onNotice,
  variant = "primary",
}: {
  readonly onNotice: (key: MessageKey) => void;
  readonly variant?: "primary" | "secondary";
}) {
  return (
    <OnlineActionModal
      permission="m62.behaviour.record"
      labelKey="m62.incident.reportAction"
      titleKey="m62.incident.reportTitle"
      descKey="m62.incident.reportDescription"
      variant={variant}
    >
      {(close) => <IncidentFields onClose={close} onNotice={onNotice} />}
    </OnlineActionModal>
  );
}
