import {
  CampusEventKindSchema,
  EventAudienceSchema,
  type CampusEvent,
  type CampusEventKind,
  type EventAudience,
} from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useCreateEvent, useLocaleSettings, useTenant, useUpdateEvent } from "@nexus/services";
import { Button, Input, Modal, Select } from "@nexus/ui-core";
import { useMemo, useState, type FormEvent } from "react";
import { useOnline } from "../../app/RouteGuard";
import { camel } from "../m38/SupportPlanList";
import {
  isConflictError,
  m64ErrorKey,
  minorToMajorInput,
  serverFieldPaths,
  useM64Permission,
} from "./actionError";
import {
  defaultEventRange,
  mapEventIssues,
  parseEventForm,
  toLocalInput,
  type EventFieldErrors,
  type EventFieldName,
} from "./eventForm";

function EventForm({
  event,
  onClose,
  onSuccess,
}: {
  readonly event?: CampusEvent;
  readonly onClose: () => void;
  readonly onSuccess: () => void;
}) {
  const t = useText();
  const online = useOnline();
  const tenant = useTenant();
  const settings = useLocaleSettings();
  const createEvent = useCreateEvent();
  const updateEvent = useUpdateEvent();
  const pending = createEvent.isPending || updateEvent.isPending;

  const isEdit = event !== undefined;
  const currency = event?.currency ?? settings.data?.currency ?? "USD";
  const [defStart, defEnd] = useMemo(() => defaultEventRange(), []);

  const [title, setTitle] = useState(event?.title ?? "");
  const [kind, setKind] = useState<CampusEventKind>(event?.kind ?? "academic");
  const [campusId, setCampusId] = useState(event?.campusId ?? "");
  const [startsAt, setStartsAt] = useState(event ? toLocalInput(event.startsAt) : defStart);
  const [endsAt, setEndsAt] = useState(event ? toLocalInput(event.endsAt) : defEnd);
  const [venue, setVenue] = useState(event?.venue ?? "");
  const [audiences, setAudiences] = useState<readonly EventAudience[]>(
    event?.audiences ?? ["learners", "guardians", "staff"],
  );
  const [capacityText, setCapacityText] = useState(
    event?.capacity != null ? String(event.capacity) : "",
  );
  const [priceText, setPriceText] = useState(
    event?.ticketPrice != null && event.currency !== null
      ? minorToMajorInput(event.ticketPrice, event.currency)
      : "",
  );
  const [fieldErrors, setFieldErrors] = useState<EventFieldErrors>({});
  const [submitError, setSubmitError] = useState<MessageKey | null>(null);

  const kindOptions = CampusEventKindSchema.options.map((value) => ({
    value,
    label: t(`m64.event.kind.${camel(value)}`),
  }));
  const campusOptions = [
    { value: "", label: t("m64.event.form.allCampuses") },
    ...(tenant.data?.campuses ?? []).map((c) => ({ value: c.id, label: c.name })),
  ];
  const clear = (field: EventFieldName) => (
    setFieldErrors((prev) => ({ ...prev, [field]: undefined })),
    setSubmitError(null)
  );

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!online) return setSubmitError("m64.action.offline");
    const parsed = parseEventForm({
      title,
      kind,
      campusId,
      startsAt,
      endsAt,
      venue,
      audiences,
      capacityText,
      priceText,
      currency,
    });
    if (!parsed.ok) return (setFieldErrors(parsed.fieldErrors), setSubmitError(parsed.submitError));

    setFieldErrors({});
    setSubmitError(null);
    try {
      if (isEdit) await updateEvent.mutateAsync({ eventId: event.id, input: parsed.data });
      else await createEvent.mutateAsync(parsed.data);
      onClose();
      onSuccess();
    } catch (err) {
      if (isEdit && isConflictError(err)) return setSubmitError("m64.event.conflictTickets");
      const mapped = mapEventIssues(serverFieldPaths(err));
      if (Object.keys(mapped).length > 0) return (setFieldErrors(mapped), setSubmitError(null));
      setSubmitError(m64ErrorKey(err));
    }
  }

  return (
    <form noValidate onSubmit={(e) => void handleSubmit(e)} className="space-y-3">
      <Input
        type="text"
        label={t("m64.event.form.title")}
        value={title}
        required
        className="min-h-11"
        onChange={(e) => (setTitle(e.target.value), clear("title"))}
        {...(fieldErrors.title ? { error: t(fieldErrors.title) } : {})}
      />
      <div className="grid gap-3 sm:grid-cols-2">
        <Select
          label={t("m64.event.form.kind")}
          options={kindOptions}
          value={kind}
          className="min-h-11"
          onChange={(e) => setKind(e.target.value as CampusEventKind)}
        />
        <Select
          label={t("m64.event.form.campus")}
          options={campusOptions}
          value={campusId}
          className="min-h-11"
          onChange={(e) => setCampusId(e.target.value)}
        />
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Input
          type="datetime-local"
          label={t("m64.event.form.startsAt")}
          value={startsAt}
          required
          className="min-h-11"
          onChange={(e) => (setStartsAt(e.target.value), clear("endsAt"))}
        />
        <Input
          type="datetime-local"
          label={t("m64.event.form.endsAt")}
          value={endsAt}
          required
          className="min-h-11"
          onChange={(e) => (setEndsAt(e.target.value), clear("endsAt"))}
          {...(fieldErrors.endsAt ? { error: t(fieldErrors.endsAt) } : {})}
        />
      </div>
      <Input
        type="text"
        label={t("m64.event.form.venue")}
        value={venue}
        required
        maxLength={100}
        className="min-h-11"
        onChange={(e) => (setVenue(e.target.value), clear("venue"))}
        {...(fieldErrors.venue ? { error: t(fieldErrors.venue) } : {})}
      />
      <fieldset className="space-y-1.5">
        <legend className="text-body-sm font-medium text-text-primary">
          {t("m64.event.form.audiences")}
        </legend>
        <div className="flex flex-wrap gap-2">
          {EventAudienceSchema.options.map((aud) => (
            <label
              key={aud}
              className="flex min-h-11 cursor-pointer items-center gap-2 rounded-md border border-border-default px-3 text-body-sm"
            >
              <input
                type="checkbox"
                checked={audiences.includes(aud)}
                onChange={() => {
                  setAudiences((p) => (p.includes(aud) ? p.filter((a) => a !== aud) : [...p, aud]));
                  clear("audiences");
                }}
              />
              <span>{t(`m64.event.audience.${camel(aud)}`)}</span>
            </label>
          ))}
        </div>
        {fieldErrors.audiences && (
          <p className="text-body-sm text-danger-text">{t(fieldErrors.audiences)}</p>
        )}
      </fieldset>
      <div className="grid gap-3 sm:grid-cols-2">
        <Input
          type="text"
          inputMode="numeric"
          label={t("m64.event.form.capacity")}
          description={t("m64.event.form.capacityHint")}
          value={capacityText}
          className="min-h-11"
          onChange={(e) => (setCapacityText(e.target.value), clear("capacity"))}
          {...(fieldErrors.capacity ? { error: t(fieldErrors.capacity) } : {})}
        />
        <Input
          type="text"
          inputMode="decimal"
          label={t("m64.event.form.ticketPrice", { currency })}
          description={t("m64.event.form.ticketPriceHint")}
          value={priceText}
          className="min-h-11"
          onChange={(e) => (setPriceText(e.target.value), clear("ticketPrice"))}
          {...(fieldErrors.ticketPrice ? { error: t(fieldErrors.ticketPrice) } : {})}
        />
      </div>
      {!online && <p className="text-body-sm text-text-secondary">{t("m64.action.offline")}</p>}
      {submitError && (
        <p role="alert" className="text-body-sm text-danger-text">
          {t(submitError)}
        </p>
      )}
      <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
        <Button variant="secondary" className="min-h-11" disabled={pending} onClick={onClose}>
          {t("common.cancel")}
        </Button>
        <Button type="submit" variant="primary" className="min-h-11" disabled={!online || pending}>
          {pending ? t("m64.action.saving") : t("m64.event.form.save")}
        </Button>
      </div>
    </form>
  );
}

/** Online-only add / edit event dialog (`m64.events.manage`). */
export function EventDialog({
  event,
  onNotice,
}: {
  readonly event?: CampusEvent;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const online = useOnline();
  const canManage = useM64Permission("m64.events.manage");
  const [open, setOpen] = useState(false);

  if (!canManage) return null;
  const isEdit = event !== undefined;

  return (
    <Modal
      open={open}
      onOpenChange={setOpen}
      trigger={
        <Button
          type="button"
          variant={isEdit ? "secondary" : "primary"}
          size={isEdit ? "sm" : "md"}
          className="min-h-11"
          disabled={!online}
        >
          {t(isEdit ? "m64.event.edit.open" : "m64.event.add.open")}
        </Button>
      }
      title={t(isEdit ? "m64.event.edit.title" : "m64.event.add.title")}
      description={t(isEdit ? "m64.event.edit.description" : "m64.event.add.description")}
    >
      {open && (
        <EventForm
          {...(event ? { event } : {})}
          onClose={() => setOpen(false)}
          onSuccess={() => onNotice(isEdit ? "m64.event.updated" : "m64.event.created")}
        />
      )}
    </Modal>
  );
}
