import {
  BehaviourIncidentEscalateInputSchema,
  SafeguardingCategorySchema,
  SafeguardingLevelSchema,
  type BehaviourIncident,
  type SafeguardingCategory,
  type SafeguardingLevel,
} from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { ApiRequestError, useEscalateBehaviourIncident } from "@nexus/services";
import { Input, Select } from "@nexus/ui-core";
import { useState, type FormEvent, type ReactNode } from "react";
import { usePatientName } from "../m61/usePatientName";
import { m62ErrorKey, m62FieldPaths } from "./actionError";
import { M62FormFooter, OnlineActionModal } from "./PointForm";
import { enumOpts, LAST4, type NoticeFn } from "./SafeguardingForms";

type Option = { readonly value: string; readonly label: string };
type EscalateField = "learnerId" | "externalReferenceLast4";

function WithLearnerOptions({
  ids,
  acc = [],
  children,
}: {
  readonly ids: readonly string[];
  readonly acc?: readonly Option[];
  readonly children: (options: readonly Option[]) => ReactNode;
}) {
  if (ids.length === 0) return children(acc);
  return (
    <NextLearnerOption key={ids[0]} id={ids[0]!} rest={ids.slice(1)} acc={acc}>
      {children}
    </NextLearnerOption>
  );
}

function NextLearnerOption({
  id,
  rest,
  acc,
  children,
}: {
  readonly id: string;
  readonly rest: readonly string[];
  readonly acc: readonly Option[];
  readonly children: (options: readonly Option[]) => ReactNode;
}) {
  const label = usePatientName("learner", id);
  return (
    <WithLearnerOptions ids={rest} acc={[...acc, { value: id, label }]}>
      {children}
    </WithLearnerOptions>
  );
}

function EscalateIncidentFields({
  incident,
  onClose,
  onNotice,
}: {
  readonly incident: BehaviourIncident;
  readonly onClose: () => void;
  readonly onNotice: NoticeFn;
}) {
  const t = useText();
  const escalate = useEscalateBehaviourIncident();
  const [learnerId, setLearnerId] = useState(
    incident.learnerIds.length === 1 ? (incident.learnerIds[0] ?? "") : "",
  );
  const [category, setCategory] = useState<SafeguardingCategory>("other");
  const [level, setLevel] = useState<SafeguardingLevel>("concern");
  const [refLast4, setRefLast4] = useState("");
  const [errors, setErrors] = useState<Partial<Record<EscalateField, MessageKey>>>({});
  const [submitError, setSubmitError] = useState<MessageKey | null>(null);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields: Partial<Record<EscalateField, MessageKey>> = {};
    if (!learnerId.trim()) fields.learnerId = "m62.point.learnerRequired";
    const last4 = refLast4.trim() || null;
    if (last4 !== null && !LAST4.test(last4))
      fields.externalReferenceLast4 = "m62.case.externalRefInvalid";
    if (Object.keys(fields).length > 0) {
      setErrors(fields);
      return setSubmitError(null);
    }
    const parsed = BehaviourIncidentEscalateInputSchema.safeParse({
      learnerId: learnerId.trim(),
      category,
      level,
      externalReferenceLast4: last4,
    });
    if (!parsed.success) return setSubmitError("m62.action.invalid");
    setErrors({});
    setSubmitError(null);
    try {
      await escalate.mutateAsync({ incidentId: incident.id, input: parsed.data });
      onClose();
      onNotice("m62.incident.escalateDone");
    } catch (err) {
      const paths = m62FieldPaths(err);
      const srv: Partial<Record<EscalateField, MessageKey>> = {};
      if (paths.has("learnerId")) srv.learnerId = "m62.point.learnerRequired";
      if (paths.has("externalReferenceLast4"))
        srv.externalReferenceLast4 = "m62.case.externalRefInvalid";
      if (Object.keys(srv).length > 0) setErrors(srv);
      else if (err instanceof ApiRequestError && err.status === 409)
        setSubmitError("m62.incident.escalateConflict");
      else setSubmitError(m62ErrorKey(err));
    }
  }

  return (
    <form noValidate onSubmit={(e) => void onSubmit(e)} className="space-y-3">
      <WithLearnerOptions ids={incident.learnerIds}>
        {(options) => (
          <Select
            label={t("m62.point.learnerLabel")}
            placeholder={t("m62.point.learnerPlaceholder")}
            options={[...options]}
            value={learnerId}
            required
            className="min-h-11"
            onChange={(e) => {
              setLearnerId(e.target.value);
              setErrors((p) => ({ ...p, learnerId: undefined }));
            }}
            {...(errors.learnerId ? { error: t(errors.learnerId) } : {})}
          />
        )}
      </WithLearnerOptions>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Select
          label={t("m62.case.categoryLabel")}
          options={enumOpts(SafeguardingCategorySchema.options, "m62.case.category", t)}
          value={category}
          className="min-h-11"
          onChange={(e) => setCategory(e.target.value as SafeguardingCategory)}
        />
        <Select
          label={t("m62.case.levelLabel")}
          options={enumOpts(SafeguardingLevelSchema.options, "m62.case.level", t)}
          value={level}
          className="min-h-11"
          onChange={(e) => setLevel(e.target.value as SafeguardingLevel)}
        />
      </div>
      <Input
        label={t("m62.case.externalRefLabel")}
        value={refLast4}
        maxLength={4}
        className="min-h-11"
        onChange={(e) => {
          setRefLast4(e.target.value);
          setErrors((p) => ({ ...p, externalReferenceLast4: undefined }));
        }}
        {...(errors.externalReferenceLast4 ? { error: t(errors.externalReferenceLast4) } : {})}
      />
      <M62FormFooter
        pending={escalate.isPending}
        submitKey="m62.incident.escalateAction"
        error={submitError}
        onClose={onClose}
      />
    </form>
  );
}

/** Online-only modal to escalate an unlinked behaviour incident into a safeguarding case. */
export function EscalateIncidentModal({
  incident,
  onNotice,
}: {
  readonly incident: BehaviourIncident;
  readonly onNotice: NoticeFn;
}) {
  if (incident.escalatedCaseId !== null) return null;
  return (
    <OnlineActionModal
      permission="m62.safeguarding.manage"
      labelKey="m62.incident.escalateAction"
      titleKey="m62.incident.escalateTitle"
      descKey="m62.incident.escalateDescription"
      variant="secondary"
    >
      {(close) => (
        <EscalateIncidentFields incident={incident} onClose={close} onNotice={onNotice} />
      )}
    </OnlineActionModal>
  );
}
