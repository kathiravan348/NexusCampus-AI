import {
  CollectorKindSchema,
  OutPassRequestInputSchema,
  type CollectorKind,
} from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import {
  useAuthorisedPickups,
  useGuardianRelationships,
  useLearners,
  useMe,
  usePeople,
  useRequestOutPass,
} from "@nexus/services";
import { Button, Input, Select } from "@nexus/ui-core";
import { useMemo, useState, type FormEvent } from "react";
import { useOnline } from "../../app/RouteGuard";
import { camel } from "../m38/SupportPlanList";
import { m53ErrorKey, serverFieldPaths } from "./actionError";

const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;
type ReqField = "learnerId" | "reason" | "leaveAt" | "returnBy" | "collectorRefId";

function toLocalInput(offsetHours: number): string {
  const date = new Date(Date.now() + offsetHours * 3_600_000);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function parseLocalIso(raw: string): string | null {
  if (!raw.trim()) return null;
  const ms = Date.parse(raw);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
}

export function RequestOutPassForm({
  onClose,
  onSuccess,
}: {
  readonly onClose: () => void;
  readonly onSuccess: (key: MessageKey) => void;
}) {
  const t = useText();
  const online = useOnline();
  const me = useMe();
  const learners = useLearners();
  const people = usePeople();
  const requestPass = useRequestOutPass();

  const personNames = useMemo(
    () => new Map((people.data?.items ?? []).map((p) => [p.id, p.preferredName ?? p.legalName])),
    [people.data],
  );
  const learnerItems = useMemo(() => learners.data?.items ?? [], [learners.data]);
  const learnerOptions = useMemo(
    () =>
      learnerItems.map((l) => ({
        value: l.id,
        label: personNames.get(l.personId) ?? t("m61.patient.learner"),
      })),
    [learnerItems, personNames, t],
  );

  const [learnerId, setLearnerId] = useState("");
  const [reason, setReason] = useState("");
  const [leaveAt, setLeaveAt] = useState(() => toLocalInput(1));
  const [returnBy, setReturnBy] = useState(() => toLocalInput(25));
  const [collectorKind, setCollectorKind] = useState<CollectorKind>("guardian");
  const [collectorRefId, setCollectorRefId] = useState("");
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<ReqField, MessageKey>>>({});
  const [submitError, setSubmitError] = useState<MessageKey | null>(null);

  const effectiveLearnerId = learnerId || learnerOptions[0]?.value || "";
  const selectedLearner = learnerItems.find((l) => l.id === effectiveLearnerId) ?? null;
  const relationships = useGuardianRelationships(selectedLearner?.personId ?? null);
  const pickups = useAuthorisedPickups(selectedLearner?.personId ?? null);

  const needsRef = collectorKind === "guardian" || collectorKind === "authorised_person";
  const collectorOptions = useMemo(() => {
    if (collectorKind === "authorised_person") {
      return (pickups.data?.items ?? []).map((p) => ({ value: p.id, label: p.name }));
    }
    if (collectorKind === "guardian") {
      const seen = new Set<string>();
      const out: { value: string; label: string }[] = [];
      for (const rel of relationships.data?.items ?? []) {
        const label = personNames.get(rel.guardianPersonId) ?? t("m53.outPass.collector.guardian");
        seen.add(rel.id);
        out.push({ value: rel.id, label });
      }
      const ownGuardian = (me.data?.roleProfiles ?? []).find(
        (r) => r.kind === "guardian" && r.status === "active",
      );
      if (ownGuardian && out.length === 0 && !seen.has(ownGuardian.id)) {
        out.push({
          value: ownGuardian.id,
          label:
            me.data?.person.preferredName ??
            me.data?.person.legalName ??
            t("m53.outPass.collector.guardian"),
        });
      }
      return out;
    }
    return [];
  }, [collectorKind, pickups.data, relationships.data, personNames, me.data, t]);

  const effectiveRefId = needsRef
    ? collectorOptions.some((o) => o.value === collectorRefId)
      ? collectorRefId
      : (collectorOptions[0]?.value ?? "")
    : "";

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!online) return setSubmitError("m53.action.offline");
    const errors: Partial<Record<ReqField, MessageKey>> = {};
    const leaveIso = parseLocalIso(leaveAt);
    const returnIso = parseLocalIso(returnBy);
    if (!effectiveLearnerId) errors.learnerId = "m53.outPass.form.learnerRequired";
    if (reason.trim().length === 0) errors.reason = "m53.outPass.form.reasonRequired";
    if (!leaveIso) errors.leaveAt = "m53.outPass.form.leaveAtRequired";
    if (!returnIso) {
      errors.returnBy = "m53.outPass.form.returnByInvalid";
    } else if (leaveIso) {
      const windowMs = Date.parse(returnIso) - Date.parse(leaveIso);
      if (windowMs <= 0 || windowMs > THIRTY_DAYS_MS)
        errors.returnBy = "m53.outPass.form.returnByInvalid";
    }
    if (needsRef && !effectiveRefId)
      errors.collectorRefId = "m53.outPass.form.collectorRefRequired";
    if (Object.keys(errors).length > 0 || !leaveIso || !returnIso)
      return (setFieldErrors(errors), setSubmitError(null));

    const parsed = OutPassRequestInputSchema.safeParse({
      learnerId: effectiveLearnerId,
      reason: reason.trim(),
      leaveAt: leaveIso,
      returnBy: returnIso,
      collectorKind,
      collectorRefId: needsRef ? effectiveRefId : null,
    });
    if (!parsed.success) return setSubmitError("m53.action.invalid");

    setFieldErrors({});
    setSubmitError(null);
    try {
      await requestPass.mutateAsync(parsed.data);
      onClose();
      onSuccess("m53.outPass.requested");
    } catch (err) {
      const paths = serverFieldPaths(err);
      const next: Partial<Record<ReqField, MessageKey>> = {};
      if (paths.has("learnerId")) next.learnerId = "m53.outPass.form.learnerRequired";
      if (paths.has("reason")) next.reason = "m53.outPass.form.reasonRequired";
      if (paths.has("leaveAt")) next.leaveAt = "m53.outPass.form.leaveAtRequired";
      if (paths.has("returnBy")) next.returnBy = "m53.outPass.form.returnByInvalid";
      if (paths.has("collectorRefId"))
        next.collectorRefId = "m53.outPass.form.collectorRefRequired";
      if (Object.keys(next).length > 0) return (setFieldErrors(next), setSubmitError(null));
      setSubmitError(m53ErrorKey(err));
    }
  }

  return (
    <form noValidate onSubmit={(event) => void handleSubmit(event)} className="space-y-3">
      <Select
        label={t("m53.outPass.form.learner")}
        options={learnerOptions}
        value={effectiveLearnerId}
        required
        className="min-h-11"
        onChange={(e) => (setLearnerId(e.target.value), setCollectorRefId(""))}
        {...(fieldErrors.learnerId ? { error: t(fieldErrors.learnerId) } : {})}
      />
      <Input
        label={t("m53.outPass.form.reason")}
        value={reason}
        required
        className="min-h-11"
        onChange={(e) => setReason(e.target.value)}
        {...(fieldErrors.reason ? { error: t(fieldErrors.reason) } : {})}
      />
      <div className="grid gap-3 sm:grid-cols-2">
        <Input
          type="datetime-local"
          label={t("m53.outPass.form.leaveAt")}
          value={leaveAt}
          required
          className="min-h-11"
          onChange={(e) => setLeaveAt(e.target.value)}
          {...(fieldErrors.leaveAt ? { error: t(fieldErrors.leaveAt) } : {})}
        />
        <Input
          type="datetime-local"
          label={t("m53.outPass.form.returnBy")}
          value={returnBy}
          required
          className="min-h-11"
          onChange={(e) => setReturnBy(e.target.value)}
          {...(fieldErrors.returnBy ? { error: t(fieldErrors.returnBy) } : {})}
        />
      </div>
      <Select
        label={t("m53.outPass.form.collectorKind")}
        options={CollectorKindSchema.options.map((v) => ({
          value: v,
          label: t(`m53.outPass.collector.${camel(v)}`),
        }))}
        value={collectorKind}
        className="min-h-11"
        onChange={(e) => (setCollectorKind(e.target.value as CollectorKind), setCollectorRefId(""))}
      />
      {needsRef && (
        <Select
          label={t("m53.outPass.form.collectorRef")}
          options={collectorOptions}
          value={effectiveRefId}
          required
          className="min-h-11"
          onChange={(e) => setCollectorRefId(e.target.value)}
          {...(fieldErrors.collectorRefId ? { error: t(fieldErrors.collectorRefId) } : {})}
        />
      )}
      {submitError && (
        <p role="alert" className="text-body-sm text-danger-text">
          {t(submitError)}
        </p>
      )}
      <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
        <Button
          variant="secondary"
          className="min-h-11"
          disabled={requestPass.isPending}
          onClick={onClose}
        >
          {t("common.cancel")}
        </Button>
        <Button
          type="submit"
          variant="primary"
          className="min-h-11"
          disabled={!online || requestPass.isPending}
        >
          {requestPass.isPending ? t("m53.action.saving") : t("m53.outPass.form.submit")}
        </Button>
      </div>
    </form>
  );
}
