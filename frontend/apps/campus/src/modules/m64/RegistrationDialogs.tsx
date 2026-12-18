import {
  EventRegistrationInputSchema,
  type AttendeeKind,
  type CampusEvent,
  type EventAudience,
  type EventRegistration,
  type TicketPayment,
} from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useLearners, useMe, usePeople, useRegisterForEvent } from "@nexus/services";
import { Button, Input, Modal, Select } from "@nexus/ui-core";
import { useMemo, useState, type FormEvent } from "react";
import { useOnline } from "../../app/RouteGuard";
import { camel } from "../m38/SupportPlanList";
import {
  isConflictError,
  m64ErrorKey,
  serverFieldPaths,
  useM64Permission,
  useOwnStaffProfileId,
} from "./actionError";

type FieldName = "eventId" | "attendeeRefId" | "guestName" | "ticketCount" | "providerReference";
type FieldErrors = Partial<Record<FieldName, MessageKey>>;
interface AttendeeOption {
  readonly value: string;
  readonly kind: AttendeeKind;
  readonly refId: string | null;
  readonly label: string;
}

const AUDIENCE_FOR: Readonly<Record<AttendeeKind, EventAudience>> = {
  learner: "learners",
  staff: "staff",
  guardian: "guardians",
  guest: "public",
};

const FIELD_KEYS: Readonly<Record<FieldName, MessageKey>> = {
  eventId: "m64.registration.form.eventRequired",
  attendeeRefId: "m64.registration.form.attendeeRequired",
  guestName: "m64.registration.form.guestNameRequired",
  ticketCount: "m64.registration.form.ticketCountInvalid",
  providerReference: "m64.registration.form.providerReferenceRequired",
};

function useAttendeeOptions(canManage: boolean): readonly AttendeeOption[] {
  const t = useText();
  const me = useMe().data;
  const ownStaffId = useOwnStaffProfileId();
  const learners = useLearners().data;
  const people = usePeople().data;
  return useMemo<readonly AttendeeOption[]>(() => {
    const out: AttendeeOption[] = [];
    const seen = new Set<string>();
    const names = new Map((people?.items ?? []).map((p) => [p.id, p.preferredName ?? p.legalName]));
    const add = (value: string, kind: AttendeeKind, refId: string | null, label: string) => {
      if (seen.has(value)) return;
      seen.add(value);
      out.push({ value, kind, refId, label });
    };
    const fallback = t("m64.registration.attendeeKind.learner");
    for (const l of learners?.items ?? []) {
      const id = l.roleProfileId;
      add(`learner:${id}`, "learner", id, names.get(l.personId) ?? fallback);
    }
    const roles = me?.roleProfiles ?? [];
    const selfL = roles.find((r) => r.kind === "learner" && r.status === "active");
    if (selfL) {
      const name = me?.person.preferredName ?? me?.person.legalName ?? t("m64.registration.you");
      add(`learner:${selfL.id}`, "learner", selfL.id, name);
    }
    if (ownStaffId)
      add(`staff:${ownStaffId}`, "staff", ownStaffId, t("m64.registration.form.selfStaff"));
    const isGuard = roles.some((r) => r.kind === "guardian" && r.status === "active");
    if (isGuard && me?.person.id) {
      const label = t("m64.registration.form.selfGuardian");
      add(`guardian:${me.person.id}`, "guardian", me.person.id, label);
    }
    if (canManage) add("guest", "guest", null, t("m64.registration.form.guestOption"));
    return out;
  }, [learners, people, me, ownStaffId, canManage, t]);
}

function RegisterForm(props: {
  readonly events: readonly CampusEvent[];
  readonly canManage: boolean;
  readonly onClose: () => void;
  readonly onSuccess: (status: EventRegistration["status"]) => void;
}) {
  const { events, canManage, onClose, onSuccess } = props;
  const t = useText();
  const online = useOnline();
  const register = useRegisterForEvent();
  const pending = register.isPending;
  const allAttendees = useAttendeeOptions(canManage);
  const publishedEvents = events.filter((e) => e.status === "published");
  const [eventId, setEventId] = useState("");
  const [attendeeKey, setAttendeeKey] = useState("");
  const [guestName, setGuestName] = useState("");
  const [ticketText, setTicketText] = useState("1");
  const [paymentChoice, setPaymentChoice] = useState<TicketPayment>("wallet");
  const [providerReference, setProviderReference] = useState("");
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [submitError, setSubmitError] = useState<MessageKey | null>(null);

  const effectiveEventId = eventId || publishedEvents[0]?.id || "";
  const selectedEvent = publishedEvents.find((e) => e.id === effectiveEventId) ?? null;
  const filtered = selectedEvent
    ? allAttendees.filter((o) => selectedEvent.audiences.includes(AUDIENCE_FOR[o.kind]))
    : allAttendees;
  const attendeeOptions = filtered.length > 0 ? filtered : allAttendees;
  const effectiveAttendee =
    attendeeOptions.find((o) => o.value === attendeeKey) ?? attendeeOptions[0] ?? null;
  const isFree = selectedEvent ? selectedEvent.ticketPrice === null : true;
  const paymentChoices: readonly TicketPayment[] = isFree
    ? ["free"]
    : effectiveAttendee?.kind === "learner"
      ? ["wallet", "online"]
      : ["online"];
  const effectivePayment: TicketPayment = paymentChoices.includes(paymentChoice)
    ? paymentChoice
    : (paymentChoices[0] ?? "free");
  const clear = (field: FieldName) => (
    setFieldErrors((prev) => ({ ...prev, [field]: undefined })),
    setSubmitError(null)
  );
  const errProp = (f: FieldName) => (fieldErrors[f] ? { error: t(fieldErrors[f]) } : {});

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!online) return setSubmitError("m64.action.offline");
    const errors: FieldErrors = {};
    const req = (bad: boolean, f: FieldName) => {
      if (bad) errors[f] = FIELD_KEYS[f];
    };
    req(!selectedEvent, "eventId");
    req(!effectiveAttendee, "attendeeRefId");
    req(effectiveAttendee?.kind === "guest" && !guestName.trim(), "guestName");
    const tickets = /^\d+$/.test(ticketText.trim()) ? Number(ticketText.trim()) : NaN;
    req(!Number.isInteger(tickets) || tickets < 1 || tickets > 10, "ticketCount");
    req(effectivePayment === "online" && !providerReference.trim(), "providerReference");
    if (Object.keys(errors).length > 0 || !selectedEvent || !effectiveAttendee)
      return (setFieldErrors(errors), setSubmitError(null));
    const parsed = EventRegistrationInputSchema.safeParse({
      eventId: selectedEvent.id,
      attendeeKind: effectiveAttendee.kind,
      attendeeRefId: effectiveAttendee.kind === "guest" ? null : effectiveAttendee.refId,
      guestName: effectiveAttendee.kind === "guest" ? guestName.trim() : null,
      ticketCount: tickets,
      payment: effectivePayment,
      providerReference: effectivePayment === "online" ? providerReference.trim() : null,
    });
    if (!parsed.success) return setSubmitError("m64.action.invalid");
    setFieldErrors({});
    setSubmitError(null);
    try {
      const result = await register.mutateAsync(parsed.data);
      onClose();
      onSuccess(result.status);
    } catch (err) {
      if (isConflictError(err)) return setSubmitError("m64.registration.conflict");
      const next: FieldErrors = {};
      for (const path of serverFieldPaths(err))
        if (path in FIELD_KEYS) next[path as FieldName] = FIELD_KEYS[path as FieldName];
      if (Object.keys(next).length > 0) return (setFieldErrors(next), setSubmitError(null));
      setSubmitError(m64ErrorKey(err));
    }
  }

  return (
    <form noValidate onSubmit={(e) => void handleSubmit(e)} className="space-y-3">
      <Select
        label={t("m64.registration.form.event")}
        options={publishedEvents.map((ev) => ({ value: ev.id, label: ev.title }))}
        value={effectiveEventId}
        required
        className="min-h-11"
        onChange={(e) => (setEventId(e.target.value), clear("eventId"))}
        {...errProp("eventId")}
      />
      <Select
        label={t("m64.registration.form.attendee")}
        options={attendeeOptions.map((o) => ({ value: o.value, label: o.label }))}
        value={effectiveAttendee?.value ?? ""}
        required
        className="min-h-11"
        onChange={(e) => (setAttendeeKey(e.target.value), clear("attendeeRefId"))}
        {...errProp("attendeeRefId")}
      />
      {canManage && effectiveAttendee?.kind === "guest" && (
        <Input
          type="text"
          label={t("m64.registration.form.guestName")}
          value={guestName}
          required
          className="min-h-11"
          onChange={(e) => (setGuestName(e.target.value), clear("guestName"))}
          {...errProp("guestName")}
        />
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <Input
          type="text"
          inputMode="numeric"
          label={t("m64.registration.form.ticketCount")}
          value={ticketText}
          required
          className="min-h-11"
          onChange={(e) => (setTicketText(e.target.value), clear("ticketCount"))}
          {...errProp("ticketCount")}
        />
        <Select
          label={t("m64.registration.form.payment")}
          options={paymentChoices.map((p) => ({
            value: p,
            label: t(`m64.registration.payment.${camel(p)}`),
          }))}
          value={effectivePayment}
          className="min-h-11"
          onChange={(e) => (
            setPaymentChoice(e.target.value as TicketPayment),
            clear("providerReference")
          )}
        />
      </div>
      {effectivePayment === "online" && (
        <Input
          type="text"
          label={t("m64.registration.form.providerReference")}
          value={providerReference}
          required
          maxLength={100}
          className="min-h-11"
          onChange={(e) => (setProviderReference(e.target.value), clear("providerReference"))}
          {...errProp("providerReference")}
        />
      )}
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
        <Button
          type="submit"
          variant="primary"
          className="min-h-11"
          disabled={!online || pending || !selectedEvent || !effectiveAttendee}
        >
          {pending ? t("m64.action.saving") : t("m64.registration.form.save")}
        </Button>
      </div>
    </form>
  );
}

/** Online-only event registration dialog (`m64.registration.create` or `m64.events.manage`). */
export function RegisterDialog(props: {
  readonly events: readonly CampusEvent[];
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const online = useOnline();
  const canManage = useM64Permission("m64.events.manage");
  const canRegister = useM64Permission("m64.registration.create");
  const [open, setOpen] = useState(false);
  if (!canManage && !canRegister) return null;
  const doneKey = (s: EventRegistration["status"]): MessageKey =>
    s === "waitlisted" ? "m64.registration.waitlisted" : "m64.registration.registered";
  return (
    <Modal
      open={open}
      onOpenChange={setOpen}
      trigger={
        <Button type="button" variant="primary" className="min-h-11" disabled={!online}>
          {t("m64.registration.add.open")}
        </Button>
      }
      title={t("m64.registration.add.title")}
      description={t("m64.registration.add.description")}
    >
      {open && (
        <RegisterForm
          events={props.events}
          canManage={canManage}
          onClose={() => setOpen(false)}
          onSuccess={(s) => props.onNotice(doneKey(s))}
        />
      )}
    </Modal>
  );
}
