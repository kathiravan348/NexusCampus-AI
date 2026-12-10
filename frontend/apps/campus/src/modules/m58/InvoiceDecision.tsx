import { VendorInvoiceDecisionInputSchema, type VendorInvoice } from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import { useDecideVendorInvoice } from "@nexus/services";
import { Button, Modal, Textarea } from "@nexus/ui-core";
import { useRef, useState, type FormEvent } from "react";
import { useProcurementWrite } from "./actionError";

export function InvoiceDecision({
  invoice,
  matched,
}: {
  readonly invoice: VendorInvoice;
  readonly matched: boolean;
}) {
  const t = useText();
  const update = useDecideVendorInvoice();
  const { online, busy, error, setError, save } = useProcurementWrite();
  const [decision, setDecision] = useState<"approved" | "rejected" | null>(null);
  const [invalid, setInvalid] = useState(false);
  const note = useRef<HTMLTextAreaElement>(null);
  const trigger = useRef<HTMLButtonElement | null>(null);
  const canApprove = invoice.status === "matched" && matched;
  const canReject = ["received", "matched", "mismatch"].includes(invoice.status);
  const canConfirm = decision === "approved" ? canApprove : decision === "rejected" && canReject;
  if (!canReject && !decision) return null;

  function open(next: "approved" | "rejected", button: HTMLButtonElement) {
    trigger.current = button;
    setError(null);
    setInvalid(false);
    setDecision(next);
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canConfirm) return;
    const parsed = VendorInvoiceDecisionInputSchema.safeParse({
      decision,
      rejectionNote: decision === "rejected" ? note.current?.value.trim() : null,
    });
    if (!parsed.success) {
      setInvalid(true);
      note.current?.focus();
      return;
    }
    void save(async () => {
      await update.mutateAsync({ invoiceId: invoice.id, input: parsed.data });
      setDecision(null);
    });
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        {canApprove && (
          <Button
            className="min-h-14"
            aria-haspopup="dialog"
            disabled={!online || busy}
            onClick={(event) => open("approved", event.currentTarget)}
          >
            {t("m58.invoiceAction.approve")}
          </Button>
        )}
        {canReject && (
          <Button
            variant="secondary"
            className="min-h-14"
            aria-haspopup="dialog"
            disabled={!online || busy}
            onClick={(event) => open("rejected", event.currentTarget)}
          >
            {t("m58.invoiceAction.reject")}
          </Button>
        )}
      </div>
      {!online && <p role="status">{t("m58.action.offline")}</p>}
      <Modal
        className="[&>div:first-child>button]:min-h-14 [&>div:first-child>button]:min-w-14"
        title={t(
          decision === "rejected" ? "m58.invoiceAction.reject" : "m58.invoiceAction.approve",
        )}
        open={decision !== null}
        onOpenChange={(next) => {
          if (next || busy) return;
          setDecision(null);
          requestAnimationFrame(() => trigger.current?.focus());
        }}
      >
        <form noValidate onSubmit={submit} className="space-y-3">
          {decision === "rejected" && (
            <Textarea
              ref={note}
              label={t("m58.invoiceAction.rejectionNote")}
              error={invalid ? t("m58.action.invalidField") : undefined}
              onChange={() => setInvalid(false)}
              disabled={!online || busy}
              maxLength={300}
              required
            />
          )}
          {!online && <p role="status">{t("m58.action.offline")}</p>}
          {error && (
            <p role="alert" className="text-body-sm text-danger-text">
              {t(error)}
            </p>
          )}
          <Button type="submit" className="min-h-14" disabled={!online || busy || !canConfirm}>
            {t("m58.action.confirm")}
          </Button>
        </form>
      </Modal>
    </div>
  );
}
