import { FacilityBookingInputSchema, type Room } from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import { useRequestBooking } from "@nexus/services";
import { Button, Input, Modal, Select } from "@nexus/ui-core";
import { useRef, useState, type FormEvent } from "react";
import { useRuntime } from "../../app/TenantRuntime";
import { facilityUtc, useFacilityWrite } from "./facilityWrite";

const FIELDS = ["roomId", "purpose", "startsAt", "endsAt", "attendees"] as const;
type Field = (typeof FIELDS)[number];

export function BookingForm({ rooms }: { readonly rooms: readonly Room[] }) {
  const t = useText();
  const { timeZone } = useRuntime();
  const request = useRequestBooking();
  const { online, busy, error, setError, save } = useFacilityWrite("m59.booking.clash");
  const [open, setOpen] = useState(false);
  const [invalid, setInvalid] = useState<ReadonlySet<Field>>(new Set());
  const [saved, setSaved] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const options = rooms
    .filter((room) => room.active)
    .map(({ id, name }) => ({ value: id, label: name }));
  const fieldError = (field: Field) =>
    invalid.has(field) ? t("m59.action.invalidField") : undefined;

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const text = (name: Field) => String(data.get(name) ?? "").trim();
    const attendees = text("attendees");
    const parsed = FacilityBookingInputSchema.safeParse({
      roomId: text("roomId"),
      purpose: text("purpose"),
      startsAt: facilityUtc(text("startsAt"), timeZone),
      endsAt: facilityUtc(text("endsAt"), timeZone),
      attendees: attendees === "" ? null : Number(attendees),
    });
    if (!parsed.success) {
      const fields = new Set(
        parsed.error.issues
          .map(({ path }) => String(path[0]))
          .filter((name): name is Field => (FIELDS as readonly string[]).includes(name)),
      );
      setInvalid(fields);
      const first = FIELDS.find((name) => fields.has(name));
      const element = first ? form.elements.namedItem(first) : null;
      if (element instanceof HTMLElement) element.focus();
      return;
    }
    void save(async () => {
      await request.mutateAsync(parsed.data);
      setSaved(true);
      setOpen(false);
      requestAnimationFrame(() => trigger.current?.focus());
    });
  }

  return (
    <div className="space-y-2">
      <Button
        ref={trigger}
        className="min-h-11"
        aria-haspopup="dialog"
        disabled={!online || busy || options.length === 0}
        onClick={() => {
          setError(null);
          setInvalid(new Set());
          setSaved(false);
          setOpen(true);
        }}
      >
        {t("m59.booking.request")}
      </Button>
      {!online && <p role="status">{t("m59.action.offline")}</p>}
      {saved && <p role="status">{t("m59.booking.requested")}</p>}
      <Modal
        title={t("m59.booking.request")}
        open={open}
        onOpenChange={(next) => {
          if (next || busy) return;
          setOpen(false);
          requestAnimationFrame(() => trigger.current?.focus());
        }}
      >
        <form noValidate onSubmit={submit} className="space-y-3">
          <Select
            name="roomId"
            label={t("m59.booking.room")}
            className="min-h-11"
            required
            error={fieldError("roomId")}
            options={[{ value: "", label: t("m59.action.choose") }, ...options]}
          />
          <Input
            name="purpose"
            label={t("m59.booking.purpose")}
            maxLength={200}
            required
            error={fieldError("purpose")}
          />
          <Input
            name="startsAt"
            type="datetime-local"
            label={t("m59.booking.startsAt")}
            required
            error={fieldError("startsAt")}
          />
          <Input
            name="endsAt"
            type="datetime-local"
            label={t("m59.booking.endsAt")}
            required
            error={fieldError("endsAt")}
          />
          <Input
            name="attendees"
            type="number"
            min={1}
            max={5000}
            label={t("m59.booking.attendees")}
            error={fieldError("attendees")}
          />
          {!online && <p role="status">{t("m59.action.offline")}</p>}
          {error && (
            <p role="alert" className="text-body-sm text-danger-text">
              {t(error)}
            </p>
          )}
          <Button type="submit" className="min-h-11" disabled={!online || busy}>
            {t("m59.action.save")}
          </Button>
        </form>
      </Modal>
    </div>
  );
}
