import {
  MaintenanceTicketStatusInputSchema,
  type MaintenanceTicket,
  type MaintenanceTicketStatus,
} from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useSetTicketStatus, useStaffEmployments } from "@nexus/services";
import { Button, Modal, Select, Textarea } from "@nexus/ui-core";
import { useRef, useState, type FormEvent } from "react";
import { useRuntime } from "../../app/TenantRuntime";
import { readFailed } from "../m35/MasteryList";
import { TimeQueryState, useM49StaffName } from "../m49/StaffPicker";
import { facilityLocalTime, useFacilityWrite } from "./facilityWrite";

type Move = Exclude<MaintenanceTicketStatus, "open">;

/** The moves the NEX-437 writes allow from each status. */
const MOVES: Record<MaintenanceTicketStatus, readonly Move[]> = {
  open: ["assigned"],
  assigned: ["assigned", "in_progress"],
  in_progress: ["assigned", "on_hold", "resolved"],
  on_hold: ["assigned", "in_progress", "resolved"],
  resolved: ["closed"],
  closed: [],
};

const LABEL: Record<Move, MessageKey> = {
  assigned: "m59.ticketAction.assign",
  in_progress: "m59.ticketAction.start",
  on_hold: "m59.ticketAction.hold",
  resolved: "m59.ticketAction.resolve",
  closed: "m59.ticketAction.close",
};

function AssigneePicker({ error }: { readonly error: string | undefined }) {
  const t = useText();
  const { timeZone } = useRuntime();
  const staff = useStaffEmployments();
  const staffName = useM49StaffName();
  if (!staff.data || readFailed(staff)) return <TimeQueryState query={staff} />;
  const today = facilityLocalTime(new Date(), timeZone).slice(0, 10);
  const ids = new Set(
    staff.data.items
      .filter(
        (row) =>
          (row.status === "active" || row.status === "on_notice") &&
          row.startDate <= today &&
          (row.endDate === null || row.endDate >= today),
      )
      .map((row) => row.staffProfileId),
  );
  return (
    <Select
      name="assignee"
      label={t("m59.ticketAction.assignee")}
      className="min-h-11"
      required
      error={error}
      options={[
        { value: "", label: t("m59.action.choose") },
        ...[...ids].map((id, index) => ({ value: id, label: staffName(id, index) })),
      ]}
    />
  );
}

/** Manager-only status moves for a maintenance ticket. Online only. */
export function TicketActions({ ticket }: { readonly ticket: MaintenanceTicket }) {
  const t = useText();
  const update = useSetTicketStatus();
  const { online, busy, error, setError, save } = useFacilityWrite();
  const [move, setMove] = useState<Move | null>(null);
  const [invalid, setInvalid] = useState(false);
  const trigger = useRef<HTMLButtonElement | null>(null);
  const moves = MOVES[ticket.status];
  if (moves.length === 0 && !move) return null;

  function close() {
    setMove(null);
    requestAnimationFrame(() => trigger.current?.focus());
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!move || !moves.includes(move)) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    const parsed = MaintenanceTicketStatusInputSchema.safeParse({
      status: move,
      assignedToStaffProfileId:
        move === "assigned" ? String(data.get("assignee") ?? "") || null : null,
      resolutionNote:
        move === "resolved" ? String(data.get("resolutionNote") ?? "").trim() || null : null,
    });
    if (!parsed.success) {
      setInvalid(true);
      const element = form.elements.namedItem(move === "assigned" ? "assignee" : "resolutionNote");
      if (element instanceof HTMLElement) element.focus();
      return;
    }
    void save(async () => {
      await update.mutateAsync({ ticketId: ticket.id, input: parsed.data });
      close();
    });
  }

  const fieldError = invalid ? t("m59.action.invalidField") : undefined;
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        {moves.map((next) => (
          <Button
            key={next}
            variant="secondary"
            className="min-h-11"
            aria-haspopup="dialog"
            disabled={!online || busy}
            onClick={(event) => {
              trigger.current = event.currentTarget;
              setError(null);
              setInvalid(false);
              setMove(next);
            }}
          >
            {t(
              next === "assigned" && ticket.assignedToStaffProfileId
                ? "m59.ticketAction.reassign"
                : LABEL[next],
            )}
          </Button>
        ))}
      </div>
      {!online && <p role="status">{t("m59.action.offline")}</p>}
      <Modal
        title={t(LABEL[move ?? "assigned"])}
        open={move !== null}
        onOpenChange={(next) => {
          if (next || busy) return;
          close();
        }}
      >
        <form noValidate onSubmit={submit} className="space-y-3">
          {move === "assigned" && <AssigneePicker error={fieldError} />}
          {move === "resolved" && (
            <Textarea
              name="resolutionNote"
              label={t("m59.ticketAction.resolutionNote")}
              error={fieldError}
              maxLength={500}
              required
            />
          )}
          {move !== "assigned" && move !== "resolved" && (
            <p className="text-body-sm text-text-secondary">{t("m59.ticketAction.confirmHint")}</p>
          )}
          {!online && <p role="status">{t("m59.action.offline")}</p>}
          {error && (
            <p role="alert" className="text-body-sm text-danger-text">
              {t(error)}
            </p>
          )}
          <Button type="submit" className="min-h-11" disabled={!online || busy}>
            {t("m59.action.confirm")}
          </Button>
        </form>
      </Modal>
    </div>
  );
}
