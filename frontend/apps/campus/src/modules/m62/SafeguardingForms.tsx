import {
  SafeguardingCaseInputSchema,
  SafeguardingCaseUpdateInputSchema,
  SafeguardingCategorySchema,
  SafeguardingLevelSchema,
  SafeguardingStatusSchema,
  type SafeguardingCase,
  type SafeguardingCategory,
  type SafeguardingLevel,
  type SafeguardingStatus,
} from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useOpenSafeguardingCase, useUpdateSafeguardingCase } from "@nexus/services";
import { Input, Select } from "@nexus/ui-core";
import { useState, type FormEvent } from "react";
import { camel } from "../m38/SupportPlanList";
import { m62ErrorKey, m62FieldPaths } from "./actionError";
import { LearnerField, M62FormFooter, OnlineActionModal } from "./PointForm";

export const LAST4 = /^[A-Za-z0-9]{4}$/;
export type NoticeFn = (key: MessageKey) => void;
type Option = { readonly value: string; readonly label: string };

export const enumOpts = (
  values: readonly string[],
  prefix: string,
  t: ReturnType<typeof useText>,
) => values.map((v) => ({ value: v, label: t(`${prefix}.${camel(v)}` as MessageKey) }));

function OpenCaseFields({
  onClose,
  onNotice,
}: {
  readonly onClose: () => void;
  readonly onNotice: NoticeFn;
}) {
  const t = useText();
  const openCase = useOpenSafeguardingCase();
  const [learnerId, setLearnerId] = useState("");
  const [category, setCategory] = useState<SafeguardingCategory>("other");
  const [level, setLevel] = useState<SafeguardingLevel>("concern");
  const [refLast4, setRefLast4] = useState("");
  const [errors, setErrors] = useState<
    Partial<Record<"learnerId" | "externalReferenceLast4", MessageKey>>
  >({});
  const [submitError, setSubmitError] = useState<MessageKey | null>(null);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields: Partial<Record<"learnerId" | "externalReferenceLast4", MessageKey>> = {};
    if (!learnerId.trim()) fields.learnerId = "m62.point.learnerRequired";
    const last4 = refLast4.trim() || null;
    if (last4 !== null && !LAST4.test(last4))
      fields.externalReferenceLast4 = "m62.case.externalRefInvalid";
    if (Object.keys(fields).length > 0) {
      setErrors(fields);
      return setSubmitError(null);
    }
    const parsed = SafeguardingCaseInputSchema.safeParse({
      learnerId: learnerId.trim(),
      category,
      level,
      externalReferenceLast4: last4,
    });
    if (!parsed.success) return setSubmitError("m62.action.invalid");
    setErrors({});
    setSubmitError(null);
    try {
      await openCase.mutateAsync(parsed.data);
      onClose();
      onNotice("m62.case.opened");
    } catch (err) {
      const paths = m62FieldPaths(err);
      const srv: Partial<Record<"learnerId" | "externalReferenceLast4", MessageKey>> = {};
      if (paths.has("learnerId")) srv.learnerId = "m62.point.learnerRequired";
      if (paths.has("externalReferenceLast4"))
        srv.externalReferenceLast4 = "m62.case.externalRefInvalid";
      if (Object.keys(srv).length > 0) setErrors(srv);
      else setSubmitError(m62ErrorKey(err));
    }
  }

  return (
    <form noValidate onSubmit={(e) => void onSubmit(e)} className="space-y-3">
      <LearnerField
        value={learnerId}
        error={errors.learnerId}
        onChange={(v) => {
          setLearnerId(v);
          setErrors((p) => ({ ...p, learnerId: undefined }));
        }}
      />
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
        pending={openCase.isPending}
        submitKey="m62.case.openAction"
        error={submitError}
        onClose={onClose}
      />
    </form>
  );
}

function UpdateCaseFields({
  item,
  leadOptions,
  onClose,
  onNotice,
}: {
  readonly item: SafeguardingCase;
  readonly leadOptions: readonly Option[];
  readonly onClose: () => void;
  readonly onNotice: NoticeFn;
}) {
  const t = useText();
  const update = useUpdateSafeguardingCase();
  const [level, setLevel] = useState<SafeguardingLevel>(item.level);
  const [status, setStatus] = useState<SafeguardingStatus>(item.status);
  const [leadId, setLeadId] = useState(item.leadStaffProfileId);
  const [leadError, setLeadError] = useState<MessageKey | null>(null);
  const [submitError, setSubmitError] = useState<MessageKey | null>(null);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!leadId.trim()) {
      setLeadError("m62.case.leadRequired");
      return setSubmitError(null);
    }
    const parsed = SafeguardingCaseUpdateInputSchema.safeParse({
      level,
      status,
      leadStaffProfileId: leadId.trim(),
    });
    if (!parsed.success) return setSubmitError("m62.action.invalid");
    setLeadError(null);
    setSubmitError(null);
    try {
      await update.mutateAsync({ caseId: item.id, input: parsed.data });
      onClose();
      onNotice("m62.case.updated");
    } catch (err) {
      if (m62FieldPaths(err).has("leadStaffProfileId")) setLeadError("m62.case.leadRequired");
      else setSubmitError(m62ErrorKey(err));
    }
  }

  return (
    <form noValidate onSubmit={(e) => void onSubmit(e)} className="space-y-3">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Select
          label={t("m62.case.levelLabel")}
          options={enumOpts(SafeguardingLevelSchema.options, "m62.case.level", t)}
          value={level}
          className="min-h-11"
          onChange={(e) => setLevel(e.target.value as SafeguardingLevel)}
        />
        <Select
          label={t("m62.case.statusLabel")}
          options={enumOpts(SafeguardingStatusSchema.options, "m62.case.status", t)}
          value={status}
          className="min-h-11"
          onChange={(e) => setStatus(e.target.value as SafeguardingStatus)}
        />
      </div>
      <Select
        label={t("m62.case.leadLabel")}
        options={[...leadOptions]}
        value={leadId}
        className="min-h-11"
        onChange={(e) => {
          setLeadId(e.target.value);
          setLeadError(null);
        }}
        {...(leadError ? { error: t(leadError) } : {})}
      />
      <M62FormFooter
        pending={update.isPending}
        submitKey="m62.case.updateAction"
        error={submitError}
        onClose={onClose}
      />
    </form>
  );
}

/** Online-only modal to open a safeguarding case (`m62.safeguarding.manage`). */
export function OpenCaseModal({ onNotice }: { readonly onNotice: NoticeFn }) {
  return (
    <OnlineActionModal
      permission="m62.safeguarding.manage"
      labelKey="m62.case.openAction"
      titleKey="m62.case.openTitle"
      descKey="m62.case.openDescription"
    >
      {(close) => <OpenCaseFields onClose={close} onNotice={onNotice} />}
    </OnlineActionModal>
  );
}

/** Online-only modal to update an open safeguarding case; hidden on closed cases. */
export function UpdateCaseModal({
  item,
  leadOptions,
  onNotice,
}: {
  readonly item: SafeguardingCase;
  readonly leadOptions: readonly Option[];
  readonly onNotice: NoticeFn;
}) {
  if (item.status === "closed") return null;
  return (
    <OnlineActionModal
      permission="m62.safeguarding.manage"
      labelKey="m62.case.updateAction"
      titleKey="m62.case.updateTitle"
      descKey="m62.case.updateDescription"
      variant="secondary"
    >
      {(close) => (
        <UpdateCaseFields
          item={item}
          leadOptions={leadOptions}
          onClose={close}
          onNotice={onNotice}
        />
      )}
    </OnlineActionModal>
  );
}
