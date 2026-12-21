import { MedicationOrderEndInputSchema, type MedicationOrder } from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useEndMedicationOrder } from "@nexus/services";
import { Button, Input, Modal } from "@nexus/ui-core";
import { useState, type FormEvent } from "react";
import { useOnline } from "../../app/RouteGuard";
import { useRuntime } from "../../app/TenantRuntime";
import { m61ErrorKey, m61FieldPaths, useM61Permission } from "./actionError";
import { M61FormFooter } from "./FormParts";
import { localDateInZone } from "./validation";

function EndOrderFields({
  order,
  today,
  onClose,
  onNotice,
}: {
  readonly order: MedicationOrder;
  readonly today: string;
  readonly onClose: () => void;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const endOrder = useEndMedicationOrder();
  const min = order.startsOn > today ? order.startsOn : today;
  const max = order.endsOn ?? undefined;
  const [endsOn, setEndsOn] = useState(today);
  const [dateError, setDateError] = useState<MessageKey | null>(null);
  const [submitError, setSubmitError] = useState<MessageKey | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsed = MedicationOrderEndInputSchema.safeParse({ endsOn });
    if (
      !parsed.success ||
      parsed.data.endsOn < min ||
      (order.endsOn !== null && parsed.data.endsOn > order.endsOn)
    ) {
      setDateError("m61.medication.end.dateInvalid");
      return setSubmitError(null);
    }
    setDateError(null);
    setSubmitError(null);
    try {
      await endOrder.mutateAsync({ orderId: order.id, input: parsed.data });
      onClose();
      onNotice("m61.medication.end.done");
    } catch (err) {
      if (m61FieldPaths(err).has("endsOn")) {
        setDateError("m61.medication.end.dateInvalid");
      } else {
        setSubmitError(m61ErrorKey(err));
      }
    }
  }

  return (
    <form noValidate onSubmit={(e) => void handleSubmit(e)} className="space-y-3">
      <Input
        type="date"
        label={t("m61.medication.end.date")}
        value={endsOn}
        min={min}
        {...(max ? { max } : {})}
        required
        className="min-h-11"
        onChange={(e) => {
          setEndsOn(e.target.value);
          setDateError(null);
        }}
        {...(dateError ? { error: t(dateError) } : {})}
      />
      <M61FormFooter
        pending={endOrder.isPending}
        submitKey="m61.medication.end.submit"
        error={submitError}
        onClose={onClose}
      />
    </form>
  );
}

/** Online-only modal to end an active medication order (`m61.health.record`). */
export function EndOrderForm({
  order,
  onNotice,
}: {
  readonly order: MedicationOrder;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const { timeZone } = useRuntime();
  const canRecord = useM61Permission("m61.health.record");
  const online = useOnline();
  const [open, setOpen] = useState(false);

  const today = localDateInZone(timeZone);
  if (!canRecord || (order.endsOn !== null && order.endsOn < today)) return null;

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Modal
        open={open}
        onOpenChange={setOpen}
        trigger={
          <Button variant="secondary" className="min-h-11" disabled={!online}>
            {t("m61.medication.end.open")}
          </Button>
        }
        title={t("m61.medication.end.title")}
      >
        {open && (
          <EndOrderFields
            order={order}
            today={today}
            onClose={() => setOpen(false)}
            onNotice={onNotice}
          />
        )}
      </Modal>
      {!online && (
        <span className="text-body-sm text-text-secondary">{t("m61.action.offline")}</span>
      )}
    </div>
  );
}
