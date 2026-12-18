import { StopAssignmentInputSchema, type StopAssignment } from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import {
  useAddStopAssignment,
  useEndStopAssignment,
  useLearners,
  usePeople,
  useTransportRoutes,
} from "@nexus/services";
import { Button, Input, Modal, Select } from "@nexus/ui-core";
import { useMemo, useState, type FormEvent } from "react";
import { useOnline } from "../../app/RouteGuard";
import { useRuntime } from "../../app/TenantRuntime";
import { m52ErrorKey, serverFieldPaths, todayIsoDate, useM52Permission } from "./actionError";
import { DialogFooter, FormStatus } from "./RoutesTab";

type StopField = "learnerId" | "routeId" | "stopId" | "validFrom" | "validTo";

function StopAssignmentForm({
  onClose,
  onSuccess,
}: {
  readonly onClose: () => void;
  readonly onSuccess: () => void;
}) {
  const t = useText();
  const online = useOnline();
  const { timeZone } = useRuntime();
  const canReadLearners = useM52Permission("m13.learner.read");
  const learners = useLearners();
  const people = usePeople();
  const routes = useTransportRoutes({ active: true });
  const addStop = useAddStopAssignment();

  const learnerOptions = useMemo(() => {
    if (!canReadLearners) return [];
    const byPerson = new Map(
      (people.data?.items ?? []).map((p) => [p.id, p.preferredName ?? p.legalName]),
    );
    return (learners.data?.items ?? []).map((l) => ({
      value: l.id,
      label: byPerson.get(l.personId) ?? t("m52.learner.fallback"),
    }));
  }, [canReadLearners, learners.data, people.data, t]);

  const activeRoutes = useMemo(
    () => [...(routes.data?.items ?? [])].sort((a, b) => a.code.localeCompare(b.code)),
    [routes.data],
  );
  const [learnerId, setLearnerId] = useState("");
  const [routeId, setRouteId] = useState("");
  const [stopId, setStopId] = useState("");
  const [validFrom, setValidFrom] = useState(() => todayIsoDate(timeZone));
  const [validTo, setValidTo] = useState("");
  const [errors, setErrors] = useState<Partial<Record<StopField, MessageKey>>>({});
  const [submitError, setSubmitError] = useState<MessageKey | null>(null);

  const effectiveLearnerId = learnerId || learnerOptions[0]?.value || "";
  const effectiveRouteId = routeId || activeRoutes[0]?.id || "";
  const selectedRoute = activeRoutes.find((r) => r.id === effectiveRouteId);
  const stopOptions = useMemo(
    () =>
      [...(selectedRoute?.stops ?? [])]
        .sort((a, b) => a.order - b.order)
        .map((s) => ({ value: s.id, label: `${s.name} (${s.scheduledTime})` })),
    [selectedRoute],
  );
  const effectiveStopId = stopOptions.some((s) => s.value === stopId)
    ? stopId
    : (stopOptions[0]?.value ?? "");
  const clear = (f: StopField) => (
    setErrors((p) => ({ ...p, [f]: undefined })),
    setSubmitError(null)
  );
  const err = (f: StopField) => (errors[f] ? { error: t(errors[f]) } : {});

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!online) return setSubmitError("m52.action.offline");
    const next: Partial<Record<StopField, MessageKey>> = {};
    if (!effectiveLearnerId) next.learnerId = "m52.stopAssignment.learnerRequired";
    if (!effectiveRouteId) next.routeId = "m52.stopAssignment.routeRequired";
    if (!effectiveStopId) next.stopId = "m52.stopAssignment.stopRequired";
    if (!validFrom) next.validFrom = "m52.stopAssignment.validFromRequired";
    else if (validTo && validTo < validFrom) next.validTo = "m52.stopAssignment.validToBeforeFrom";
    if (Object.keys(next).length > 0) return (setErrors(next), setSubmitError(null));

    const parsed = StopAssignmentInputSchema.safeParse({
      learnerId: effectiveLearnerId,
      routeId: effectiveRouteId,
      stopId: effectiveStopId,
      validFrom,
      validTo: validTo || null,
    });
    if (!parsed.success) return setSubmitError("m52.action.invalid");
    setErrors({});
    setSubmitError(null);
    try {
      await addStop.mutateAsync(parsed.data);
      onClose();
      onSuccess();
    } catch (e) {
      if (serverFieldPaths(e).has("validTo"))
        return (
          setErrors({ validTo: "m52.stopAssignment.validToBeforeFrom" }),
          setSubmitError(null)
        );
      setSubmitError(m52ErrorKey(e));
    }
  }

  return (
    <form noValidate onSubmit={(e) => void handleSubmit(e)} className="space-y-3">
      <Select
        label={t("m52.stopAssignment.learner")}
        placeholder={t("m52.stopAssignment.learnerPlaceholder")}
        options={learnerOptions}
        value={effectiveLearnerId}
        required
        className="min-h-11"
        onChange={(e) => (setLearnerId(e.target.value), clear("learnerId"))}
        {...err("learnerId")}
      />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Select
          label={t("m52.stopAssignment.route")}
          options={activeRoutes.map((r) => ({ value: r.id, label: `${r.code} — ${r.name}` }))}
          value={effectiveRouteId}
          required
          className="min-h-11"
          onChange={(e) => (setRouteId(e.target.value), setStopId(""), clear("routeId"))}
          {...err("routeId")}
        />
        <Select
          label={t("m52.stopAssignment.stop")}
          options={stopOptions}
          value={effectiveStopId}
          required
          className="min-h-11"
          onChange={(e) => (setStopId(e.target.value), clear("stopId"))}
          {...err("stopId")}
        />
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Input
          type="date"
          label={t("m52.stopAssignment.validFrom")}
          value={validFrom}
          required
          className="min-h-11"
          onChange={(e) => (setValidFrom(e.target.value), clear("validFrom"), clear("validTo"))}
          {...err("validFrom")}
        />
        <Input
          type="date"
          label={t("m52.stopAssignment.validTo")}
          value={validTo}
          className="min-h-11"
          onChange={(e) => (setValidTo(e.target.value), clear("validTo"))}
          {...err("validTo")}
        />
      </div>
      <FormStatus online={online} error={submitError} />
      <DialogFooter
        busy={addStop.isPending}
        disabled={!online}
        cancelLabel={t("common.cancel")}
        submitLabel={addStop.isPending ? t("m52.action.saving") : t("m52.stopAssignment.submit")}
        onCancel={onClose}
      />
    </form>
  );
}

/** Online-only modal to assign a learner to a route stop (`m52.transport.manage`). */
export function StopAssignmentDialog({
  onNotice,
}: {
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const online = useOnline();
  const canManage = useM52Permission("m52.transport.manage");
  const [open, setOpen] = useState(false);
  if (!canManage) return null;

  return (
    <Modal
      open={open}
      onOpenChange={setOpen}
      trigger={
        <Button variant="primary" className="min-h-11" disabled={!online}>
          {t("m52.stopAssignment.add.open")}
        </Button>
      }
      title={t("m52.stopAssignment.add.title")}
      description={t("m52.stopAssignment.add.description")}
    >
      {open && (
        <StopAssignmentForm
          onClose={() => setOpen(false)}
          onSuccess={() => onNotice("m52.stopAssignment.added")}
        />
      )}
    </Modal>
  );
}

/** Online-only confirmation to end an open learner stop assignment (`m52.transport.manage`). */
export function EndStopAssignmentButton({
  assignment,
  onNotice,
}: {
  readonly assignment: StopAssignment;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const online = useOnline();
  const canManage = useM52Permission("m52.transport.manage");
  const endAssignment = useEndStopAssignment();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<MessageKey | null>(null);
  if (!canManage || assignment.validTo !== null) return null;

  async function confirm() {
    if (!online) return setError("m52.action.offline");
    setError(null);
    try {
      await endAssignment.mutateAsync({ assignmentId: assignment.id });
      setOpen(false);
      onNotice("m52.stopAssignment.ended");
    } catch (e) {
      setError(m52ErrorKey(e));
    }
  }

  return (
    <Modal
      open={open}
      onOpenChange={(next) => (setOpen(next), setError(null))}
      trigger={
        <Button variant="secondary" size="sm" className="min-h-11" disabled={!online}>
          {t("m52.stopAssignment.end.open")}
        </Button>
      }
      title={t("m52.stopAssignment.end.title")}
      description={t("m52.stopAssignment.end.description")}
    >
      <div className="space-y-3">
        <FormStatus online={online} error={error} />
        <DialogFooter
          busy={endAssignment.isPending}
          disabled={!online}
          submitVariant="danger"
          cancelLabel={t("common.cancel")}
          submitLabel={
            endAssignment.isPending ? t("m52.action.saving") : t("m52.stopAssignment.end.confirm")
          }
          onCancel={() => setOpen(false)}
          onSubmitClick={() => void confirm()}
        />
      </div>
    </Modal>
  );
}
