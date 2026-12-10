import {
  MaintenanceCategorySchema,
  MaintenancePrioritySchema,
  MaintenanceTicketInputSchema,
  type Room,
} from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useRaiseMaintenanceTicket } from "@nexus/services";
import { Button, Input, Modal, Select, Textarea } from "@nexus/ui-core";
import { useRef, useState, type FormEvent } from "react";
import { camel } from "../m38/SupportPlanList";
import { useFacilityWrite } from "./facilityWrite";

const FIELDS = ["roomId", "locationText", "category", "priority", "description"] as const;
type Field = (typeof FIELDS)[number];

/** Report a maintenance problem; queued in the outbox when offline (L2). */
export function TicketForm({ rooms }: { readonly rooms: readonly Room[] }) {
  const t = useText();
  const raise = useRaiseMaintenanceTicket();
  const { busy, error, setError, save } = useFacilityWrite();
  const [clientId, setClientId] = useState<string | null>(null);
  const [invalid, setInvalid] = useState<ReadonlySet<Field>>(new Set());
  const [status, setStatus] = useState<MessageKey | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const roomOptions = rooms
    .filter((room) => room.active)
    .map(({ id, name }) => ({ value: id, label: name }));
  const fieldError = (field: Field) =>
    invalid.has(field) ? t("m59.action.invalidField") : undefined;

  function close() {
    setClientId(null);
    requestAnimationFrame(() => trigger.current?.focus());
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!clientId) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    const text = (name: Field) => String(data.get(name) ?? "").trim();
    const parsed = MaintenanceTicketInputSchema.safeParse({
      clientId,
      roomId: text("roomId") || null,
      assetId: null,
      locationText: text("locationText") || null,
      category: text("category"),
      priority: text("priority"),
      description: text("description"),
      reportedAt: new Date().toISOString().replace(/\.\d{3}Z$/, "Z"),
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
      const result = await raise.mutateAsync(parsed.data);
      setStatus(result.queued ? "m59.ticket.queued" : "m59.ticket.saved");
      close();
    }, true);
  }

  return (
    <div className="space-y-2">
      <Button
        ref={trigger}
        className="min-h-11"
        aria-haspopup="dialog"
        disabled={busy}
        onClick={() => {
          setError(null);
          setInvalid(new Set());
          setStatus(null);
          setClientId(crypto.randomUUID());
        }}
      >
        {t("m59.ticket.report")}
      </Button>
      {status && <p role="status">{t(status)}</p>}
      <Modal
        title={t("m59.ticket.report")}
        open={clientId !== null}
        onOpenChange={(next) => {
          if (next || busy) return;
          close();
        }}
      >
        <form noValidate onSubmit={submit} className="space-y-3">
          <Select
            name="roomId"
            label={t("m59.ticket.room")}
            className="min-h-11"
            error={fieldError("roomId")}
            options={[{ value: "", label: t("m59.ticket.noRoom") }, ...roomOptions]}
          />
          <Input
            name="locationText"
            label={t("m59.ticket.location")}
            description={t("m59.ticket.locationHint")}
            maxLength={200}
            error={fieldError("locationText")}
          />
          <Select
            name="category"
            label={t("m59.ticket.category")}
            className="min-h-11"
            required
            error={fieldError("category")}
            options={[
              { value: "", label: t("m59.action.choose") },
              ...MaintenanceCategorySchema.options.map((value) => ({
                value,
                label: t(`m59.category.${camel(value)}`),
              })),
            ]}
          />
          <Select
            name="priority"
            label={t("m59.ticket.priority")}
            className="min-h-11"
            required
            defaultValue="normal"
            error={fieldError("priority")}
            options={MaintenancePrioritySchema.options.map((value) => ({
              value,
              label: t(`m59.priority.${camel(value)}`),
            }))}
          />
          <Textarea
            name="description"
            label={t("m59.ticket.description")}
            maxLength={2000}
            required
            error={fieldError("description")}
          />
          {error && (
            <p role="alert" className="text-body-sm text-danger-text">
              {t(error)}
            </p>
          )}
          <Button type="submit" className="min-h-11" disabled={busy}>
            {t("m59.action.save")}
          </Button>
        </form>
      </Modal>
    </div>
  );
}
