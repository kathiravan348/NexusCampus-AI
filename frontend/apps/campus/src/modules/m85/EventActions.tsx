import {
  EmergencyKindSchema,
  EmergencyModeSchema,
  EmergencyStartInputSchema,
  type EmergencyEvent,
  type EmergencyKind,
  type EmergencyMode,
} from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useCancelEmergency, useEndEmergency, useStartEmergency, useTenant } from "@nexus/services";
import { Button, Input, Select } from "@nexus/ui-core";
import { useState, type FormEvent } from "react";
import { useOnline } from "../../app/RouteGuard";
import { ActionModal, DialogFooter, serverFieldPaths } from "../m60/PassesTab";
import { BroadcastDialog } from "./BroadcastDialog";
import { FormStatus, m85ErrorKey, useM85Permission } from "./EventsTab";

export { ActionModal, DialogFooter, FormStatus, m85ErrorKey, serverFieldPaths, useM85Permission };

function StartEventForm({
  start,
  onClose,
  onSuccess,
}: {
  readonly start: ReturnType<typeof useStartEmergency>;
  readonly onClose: () => void;
  readonly onSuccess: (queued: boolean) => void;
}) {
  const t = useText();
  const tenant = useTenant();
  const [campusId, setCampusId] = useState("");
  const [kind, setKind] = useState<EmergencyKind>("fire");
  const [mode, setMode] = useState<EmergencyMode>("drill");
  const [title, setTitle] = useState("");
  const [confirmReal, setConfirmReal] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<{ title?: MessageKey; campusId?: MessageKey }>({});
  const [submitError, setSubmitError] = useState<MessageKey | null>(null);

  const campusOptions = [
    { value: "", label: t("m85.event.allCampuses") },
    ...(tenant.data?.campuses ?? []).map((c) => ({ value: c.id, label: c.name })),
  ];
  const kindOptions = EmergencyKindSchema.options.map((v) => ({
    value: v,
    label: t(`m85.event.kind.${v}`),
  }));
  const modeOptions = EmergencyModeSchema.options.map((v) => ({
    value: v,
    label: t(`m85.event.mode.${v}`),
  }));

  function applyPaths(paths: ReadonlySet<string>): boolean {
    const next: { title?: MessageKey; campusId?: MessageKey } = {};
    if (paths.has("title")) next.title = "m85.event.start.titleRequired";
    if (paths.has("campusId")) next.campusId = "m85.event.start.campusInvalid";
    setFieldErrors(next);
    return Object.keys(next).length > 0;
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsed = EmergencyStartInputSchema.safeParse({
      campusId: campusId === "" ? null : campusId,
      kind,
      mode,
      title: title.trim(),
      clientId: globalThis.crypto.randomUUID(),
      deviceId: null,
    });
    if (!parsed.success) {
      const hasField = applyPaths(new Set(parsed.error.issues.map((i) => String(i.path[0] ?? ""))));
      setSubmitError(hasField ? null : "m85.action.invalid");
      return;
    }
    if (mode === "real" && !confirmReal) {
      setFieldErrors({});
      setSubmitError(null);
      setConfirmReal(true);
      return;
    }
    setFieldErrors({});
    setSubmitError(null);
    try {
      const result = await start.mutateAsync(parsed.data);
      onClose();
      onSuccess(result.queued);
    } catch (err) {
      setConfirmReal(false);
      if (!applyPaths(serverFieldPaths(err)))
        setSubmitError(m85ErrorKey(err, { allowOffline: true }));
    }
  }

  return (
    <form noValidate onSubmit={(e) => void handleSubmit(e)} className="space-y-3">
      <Select
        label={t("m85.event.start.scope")}
        options={campusOptions}
        value={campusId}
        className="min-h-11"
        onChange={(e) => {
          setCampusId(e.target.value);
          setConfirmReal(false);
          setFieldErrors((prev) => ({ ...prev, campusId: undefined }));
          setSubmitError(null);
        }}
        {...(fieldErrors.campusId ? { error: t(fieldErrors.campusId) } : {})}
      />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Select
          label={t("m85.event.start.kind")}
          options={kindOptions}
          value={kind}
          className="min-h-11"
          onChange={(e) => {
            setKind(e.target.value as EmergencyKind);
            setConfirmReal(false);
          }}
        />
        <Select
          label={t("m85.event.start.mode")}
          options={modeOptions}
          value={mode}
          className="min-h-11"
          onChange={(e) => {
            setMode(e.target.value as EmergencyMode);
            setConfirmReal(false);
          }}
        />
      </div>
      <Input
        label={t("m85.event.start.eventTitle")}
        value={title}
        required
        maxLength={120}
        className="min-h-11"
        onChange={(e) => {
          setTitle(e.target.value);
          setConfirmReal(false);
          setFieldErrors((prev) => ({ ...prev, title: undefined }));
          setSubmitError(null);
        }}
        {...(fieldErrors.title ? { error: t(fieldErrors.title) } : {})}
      />
      {confirmReal && (
        <p className="rounded-md border border-border-default bg-danger-subtle p-3 text-body-sm text-danger-text">
          {t("m85.event.start.realConfirm")}
        </p>
      )}
      <FormStatus online={true} error={submitError} />
      <DialogFooter
        busy={start.isPending}
        online={true}
        cancelLabel={confirmReal ? t("m85.event.start.back") : t("common.cancel")}
        submitLabel={
          start.isPending
            ? t("m85.action.saving")
            : confirmReal
              ? t("m85.event.start.realConfirmSubmit")
              : t("m85.event.start.submit")
        }
        submitVariant={confirmReal ? "danger" : "primary"}
        onCancel={confirmReal ? () => setConfirmReal(false) : onClose}
      />
    </form>
  );
}

/** Offline-capable "Start event" button and dialog (`m85.emergency.manage`). */
export function StartEventAction({ onNotice }: { readonly onNotice: (key: MessageKey) => void }) {
  const t = useText();
  const canManage = useM85Permission("m85.emergency.manage");
  const [open, setOpen] = useState(false);
  const start = useStartEmergency();

  if (!canManage) return null;

  return (
    <div className="flex flex-col items-end gap-1">
      <ActionModal
        open={open}
        onOpenChange={setOpen}
        variant="primary"
        disabled={false}
        label={t("m85.event.start.open")}
        title={t("m85.event.start.title")}
        description={t("m85.event.start.description")}
      >
        <StartEventForm
          start={start}
          onClose={() => setOpen(false)}
          onSuccess={(queued) => onNotice(queued ? "m85.offline.queued" : "m85.event.started")}
        />
      </ActionModal>
    </div>
  );
}

/** Actions on an active emergency event (End, Cancel, Send broadcast). */
export function EventActions({
  event,
  onNotice,
}: {
  readonly event: EmergencyEvent;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const canManage = useM85Permission("m85.emergency.manage");
  const canBroadcast = useM85Permission("m85.broadcast.send");
  const online = useOnline();
  const endEvent = useEndEmergency();
  const cancelEvent = useCancelEmergency();
  const [cancelOpen, setCancelOpen] = useState(false);
  const [actionError, setActionError] = useState<MessageKey | null>(null);

  if (event.status !== "active" || (!canManage && !canBroadcast)) return null;
  const busy = endEvent.isPending || cancelEvent.isPending;

  async function run(fn: () => Promise<{ queued: boolean }>, okKey: MessageKey) {
    setActionError(null);
    try {
      const result = await fn();
      setCancelOpen(false);
      onNotice(result.queued ? "m85.offline.queued" : okKey);
    } catch (err) {
      setActionError(m85ErrorKey(err, { allowOffline: true }));
    }
  }

  return (
    <div className="space-y-2 pt-2">
      <div className="flex flex-wrap items-center gap-2">
        {canBroadcast && <BroadcastDialog event={event} onNotice={onNotice} />}
        {canManage && (
          <>
            <Button
              variant="secondary"
              className="min-h-11"
              disabled={busy}
              onClick={() =>
                void run(
                  () =>
                    endEvent.mutateAsync({
                      eventId: event.id,
                      clientId: globalThis.crypto.randomUUID(),
                      deviceId: null,
                    }),
                  "m85.event.ended",
                )
              }
            >
              {endEvent.isPending ? t("m85.action.saving") : t("m85.event.end.open")}
            </Button>
            <ActionModal
              open={cancelOpen}
              onOpenChange={(o) => {
                setCancelOpen(o);
                if (!o) setActionError(null);
              }}
              disabled={busy}
              label={t("m85.event.cancel.open")}
              title={t("m85.event.cancel.title")}
              description={t("m85.event.cancel.confirm")}
            >
              <div className="space-y-4">
                <FormStatus online={true} error={actionError} />
                <DialogFooter
                  busy={cancelEvent.isPending}
                  online={true}
                  cancelLabel={t("m85.event.cancel.keep")}
                  submitLabel={
                    cancelEvent.isPending ? t("m85.action.saving") : t("m85.event.cancel.submit")
                  }
                  submitVariant="danger"
                  onCancel={() => setCancelOpen(false)}
                  onSubmitClick={() =>
                    void run(
                      () =>
                        cancelEvent.mutateAsync({
                          eventId: event.id,
                          clientId: globalThis.crypto.randomUUID(),
                          deviceId: null,
                        }),
                      "m85.event.cancelled",
                    )
                  }
                />
              </div>
            </ActionModal>
          </>
        )}
      </div>
      <FormStatus online={online || !canBroadcast} error={cancelOpen ? null : actionError} />
    </div>
  );
}
