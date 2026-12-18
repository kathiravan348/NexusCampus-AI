import { DelayAlertInputSchema, type TransportTrip } from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useSendDelayAlert } from "@nexus/services";
import { Button, Input, Modal, Textarea } from "@nexus/ui-core";
import { useState, type FormEvent } from "react";
import { useOnline } from "../../app/RouteGuard";
import { m52ErrorKey, serverFieldPaths, useM52Permission } from "./actionError";

type FieldName = "delayMinutes" | "message";
type FieldErrors = Partial<Record<FieldName, MessageKey>>;

function DelayAlertForm({
  trip,
  onClose,
  onSent,
}: {
  readonly trip: TransportTrip;
  readonly onClose: () => void;
  readonly onSent: (recipients: number) => void;
}) {
  const t = useText();
  const online = useOnline();
  const sendAlert = useSendDelayAlert();
  const [delayText, setDelayText] = useState("10");
  const [message, setMessage] = useState("");
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [submitError, setSubmitError] = useState<MessageKey | null>(null);

  const clear = (field: FieldName) => {
    setFieldErrors((prev) => ({ ...prev, [field]: undefined }));
    setSubmitError(null);
  };

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!online) return setSubmitError("m52.action.offline");

    const errors: FieldErrors = {};
    const trimmedDelay = delayText.trim();
    const delayMinutes = /^\d+$/.test(trimmedDelay)
      ? Number.parseInt(trimmedDelay, 10)
      : Number.NaN;
    if (!Number.isInteger(delayMinutes) || delayMinutes < 1 || delayMinutes > 600) {
      errors.delayMinutes = "m52.alert.delayInvalid";
    }
    const trimmedMessage = message.trim();
    if (!trimmedMessage || trimmedMessage.length > 300) {
      errors.message = "m52.alert.messageRequired";
    }
    if (Object.keys(errors).length > 0) return (setFieldErrors(errors), setSubmitError(null));

    const parsed = DelayAlertInputSchema.safeParse({
      tripId: trip.id,
      delayMinutes,
      message: trimmedMessage,
    });
    if (!parsed.success) return setSubmitError("m52.action.invalid");

    setFieldErrors({});
    setSubmitError(null);
    try {
      const created = await sendAlert.mutateAsync(parsed.data);
      onClose();
      onSent(created.recipients);
    } catch (err) {
      const paths = serverFieldPaths(err);
      const next: FieldErrors = {};
      if (paths.has("delayMinutes")) next.delayMinutes = "m52.alert.delayInvalid";
      if (paths.has("message")) next.message = "m52.alert.messageRequired";
      if (Object.keys(next).length > 0) {
        setFieldErrors(next);
        setSubmitError(null);
      } else {
        setSubmitError(m52ErrorKey(err));
      }
    }
  }

  return (
    <form noValidate onSubmit={(event) => void handleSubmit(event)} className="space-y-3">
      <Input
        type="number"
        min={1}
        max={600}
        label={t("m52.alert.delayMinutes")}
        value={delayText}
        required
        className="min-h-11"
        onChange={(e) => (setDelayText(e.target.value), clear("delayMinutes"))}
        {...(fieldErrors.delayMinutes ? { error: t(fieldErrors.delayMinutes) } : {})}
      />
      <Textarea
        label={t("m52.alert.message")}
        value={message}
        required
        maxLength={300}
        onChange={(e) => (setMessage(e.target.value), clear("message"))}
        {...(fieldErrors.message ? { error: t(fieldErrors.message) } : {})}
      />
      {!online && <p className="text-body-sm text-text-secondary">{t("m52.action.offline")}</p>}
      {submitError && (
        <p role="alert" className="text-body-sm text-danger-text">
          {t(submitError)}
        </p>
      )}
      <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
        <Button
          variant="secondary"
          className="min-h-11"
          disabled={sendAlert.isPending}
          onClick={onClose}
        >
          {t("common.cancel")}
        </Button>
        <Button
          type="submit"
          variant="primary"
          className="min-h-11"
          disabled={!online || sendAlert.isPending}
        >
          {sendAlert.isPending ? t("m52.action.saving") : t("m52.alert.submit")}
        </Button>
      </div>
    </form>
  );
}

/**
 * Online-only delay alert modal (`m52.transport.manage`) on scheduled or running trips.
 * Reports only the recipient count from the server — never names or message text (V-7).
 */
export function DelayAlertDialog({
  trip,
  onSent,
}: {
  readonly trip: TransportTrip;
  readonly onSent: (recipients: number) => void;
}) {
  const t = useText();
  const online = useOnline();
  const canManage = useM52Permission("m52.transport.manage");
  const [open, setOpen] = useState(false);

  if (!canManage) return null;
  if (trip.status !== "scheduled" && trip.status !== "running") return null;

  return (
    <Modal
      open={open}
      onOpenChange={setOpen}
      trigger={
        <Button variant="secondary" size="sm" className="min-h-11" disabled={!online}>
          {t("m52.alert.open")}
        </Button>
      }
      title={t("m52.alert.title")}
      description={t("m52.alert.description")}
    >
      {open && <DelayAlertForm trip={trip} onClose={() => setOpen(false)} onSent={onSent} />}
    </Modal>
  );
}
