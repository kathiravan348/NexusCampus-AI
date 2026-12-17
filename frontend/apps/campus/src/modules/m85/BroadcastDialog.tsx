import {
  BroadcastAudienceSchema,
  BroadcastChannelSchema,
  EmergencyBroadcastInputSchema,
  type BroadcastAudience,
  type BroadcastChannel,
  type EmergencyEvent,
} from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useEmergencyAiDrafts, useSendBroadcast } from "@nexus/services";
import { Badge, Checkbox, Select, Textarea } from "@nexus/ui-core";
import { useState, type FormEvent } from "react";
import { useOnline } from "../../app/RouteGuard";
import {
  ActionModal,
  DialogFooter,
  FormStatus,
  m85ErrorKey,
  serverFieldPaths,
  useM85Permission,
} from "./EventActions";

type FieldName = "channels" | "audiences" | "message" | "aiDraftId";
type FieldErrors = Partial<Record<FieldName, MessageKey>>;

function toggle<T extends string>(items: readonly T[], value: T, checked: boolean): T[] {
  if (checked) return items.includes(value) ? [...items] : [...items, value];
  return items.filter((item) => item !== value);
}

function BroadcastFields({
  eventId,
  onClose,
  onSuccess,
}: {
  readonly eventId: string;
  readonly onClose: () => void;
  readonly onSuccess: () => void;
}) {
  const t = useText();
  const online = useOnline();
  const send = useSendBroadcast();
  const drafts = useEmergencyAiDrafts({ eventId });

  const [channels, setChannels] = useState<BroadcastChannel[]>(["push"]);
  const [audiences, setAudiences] = useState<BroadcastAudience[]>(["staff"]);
  const [draftId, setDraftId] = useState("");
  const [message, setMessage] = useState("");
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [submitError, setSubmitError] = useState<MessageKey | null>(null);

  // Only accepted or edited broadcast drafts belonging to this event may be sent (A-4).
  const approvedDrafts = (drafts.data?.items ?? []).filter(
    (draft) =>
      draft.kind === "broadcast_message" &&
      draft.eventId === eventId &&
      (draft.decision === "accepted" || draft.decision === "edited"),
  );
  const selectedDraft = approvedDrafts.find((draft) => draft.id === draftId);
  const draftOptions = [
    { value: "", label: t("m85.broadcast.send.noDraft") },
    ...approvedDrafts.map((draft) => ({
      value: draft.id,
      label: draft.text.length > 80 ? `${draft.text.slice(0, 77)}…` : draft.text,
    })),
  ];

  function applyPaths(paths: ReadonlySet<string>): boolean {
    const next: FieldErrors = {};
    if (paths.has("channels")) next.channels = "m85.broadcast.send.channelsRequired";
    if (paths.has("audiences")) next.audiences = "m85.broadcast.send.audiencesRequired";
    if (paths.has("message")) next.message = "m85.broadcast.send.messageRequired";
    if (paths.has("aiDraftId")) next.aiDraftId = "m85.broadcast.send.draftInvalid";
    setFieldErrors(next);
    return Object.keys(next).length > 0;
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!online) return setSubmitError("m85.action.offline");
    const body = {
      eventId,
      channels,
      audiences,
      message: selectedDraft ? selectedDraft.text : message.trim(),
      aiDraftId: selectedDraft ? selectedDraft.id : null,
    };
    const parsed = EmergencyBroadcastInputSchema.safeParse(body);
    if (!parsed.success) {
      const hasField = applyPaths(new Set(parsed.error.issues.map((i) => String(i.path[0] ?? ""))));
      setSubmitError(hasField ? null : "m85.action.invalid");
      return;
    }
    setFieldErrors({});
    setSubmitError(null);
    try {
      await send.mutateAsync(parsed.data);
      onClose();
      onSuccess();
    } catch (err) {
      if (!applyPaths(serverFieldPaths(err))) setSubmitError(m85ErrorKey(err));
    }
  }

  return (
    <form noValidate onSubmit={(e) => void handleSubmit(e)} className="space-y-3">
      <fieldset className="space-y-2">
        <legend className="text-body-sm font-medium text-text-primary">
          {t("m85.broadcast.send.channels")}
        </legend>
        <div className="grid grid-cols-2 gap-2">
          {BroadcastChannelSchema.options.map((channel) => (
            <Checkbox
              key={channel}
              label={t(`m85.broadcast.channel.${channel}`)}
              checked={channels.includes(channel)}
              containerClassName="min-h-11 justify-center"
              onCheckedChange={(checked) => {
                setChannels((prev) => toggle(prev, channel, checked === true));
                setFieldErrors((prev) => ({ ...prev, channels: undefined }));
                setSubmitError(null);
              }}
            />
          ))}
        </div>
        {fieldErrors.channels && (
          <p role="alert" className="text-body-sm text-danger-text">
            {t(fieldErrors.channels)}
          </p>
        )}
      </fieldset>
      <fieldset className="space-y-2">
        <legend className="text-body-sm font-medium text-text-primary">
          {t("m85.broadcast.send.audiences")}
        </legend>
        <div className="grid grid-cols-2 gap-2">
          {BroadcastAudienceSchema.options.map((audience) => (
            <Checkbox
              key={audience}
              label={t(`m85.broadcast.audience.${audience}`)}
              checked={audiences.includes(audience)}
              containerClassName="min-h-11 justify-center"
              onCheckedChange={(checked) => {
                setAudiences((prev) => toggle(prev, audience, checked === true));
                setFieldErrors((prev) => ({ ...prev, audiences: undefined }));
                setSubmitError(null);
              }}
            />
          ))}
        </div>
        {fieldErrors.audiences && (
          <p role="alert" className="text-body-sm text-danger-text">
            {t(fieldErrors.audiences)}
          </p>
        )}
      </fieldset>
      <Select
        label={t("m85.broadcast.send.useDraft")}
        options={draftOptions}
        value={selectedDraft?.id ?? ""}
        className="min-h-11"
        onChange={(e) => {
          setDraftId(e.target.value);
          setFieldErrors((prev) => ({ ...prev, aiDraftId: undefined, message: undefined }));
          setSubmitError(null);
        }}
        {...(fieldErrors.aiDraftId ? { error: t(fieldErrors.aiDraftId) } : {})}
      />
      {selectedDraft && (
        <div>
          <Badge tone="brand">{t("m85.draft.aiBadge")}</Badge>
        </div>
      )}
      <Textarea
        label={t("m85.broadcast.send.message")}
        value={selectedDraft ? selectedDraft.text : message}
        readOnly={selectedDraft !== undefined}
        required
        maxLength={500}
        onChange={(e) => {
          setMessage(e.target.value);
          setFieldErrors((prev) => ({ ...prev, message: undefined }));
          setSubmitError(null);
        }}
        {...(fieldErrors.message ? { error: t(fieldErrors.message) } : {})}
      />
      <FormStatus online={online} error={submitError} />
      <DialogFooter
        busy={send.isPending}
        online={online}
        cancelLabel={t("common.cancel")}
        submitLabel={send.isPending ? t("m85.action.saving") : t("m85.broadcast.send.submit")}
        onCancel={onClose}
      />
    </form>
  );
}

/** Online-only broadcast dialog (`m85.broadcast.send`); offers only accepted/edited drafts of the event. */
export function BroadcastDialog({
  event,
  onNotice,
}: {
  readonly event: EmergencyEvent;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const online = useOnline();
  const canBroadcast = useM85Permission("m85.broadcast.send");
  const [open, setOpen] = useState(false);

  if (!canBroadcast || event.status !== "active") return null;

  return (
    <ActionModal
      open={open}
      onOpenChange={setOpen}
      variant="primary"
      disabled={!online}
      label={t("m85.broadcast.send.open")}
      title={t("m85.broadcast.send.title")}
      description={t("m85.broadcast.send.description")}
    >
      <BroadcastFields
        eventId={event.id}
        onClose={() => setOpen(false)}
        onSuccess={() => onNotice("m85.broadcast.sent")}
      />
    </ActionModal>
  );
}
