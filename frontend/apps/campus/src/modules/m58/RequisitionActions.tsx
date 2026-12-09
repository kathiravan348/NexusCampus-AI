import { PurchaseRequisitionDecisionInputSchema, type PurchaseRequisition } from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import { useDecideRequisition, useSetRequisitionStatus } from "@nexus/services";
import { Button, Modal, Textarea } from "@nexus/ui-core";
import { useRef, useState, type FormEvent } from "react";
import { formField } from "../m57/actionError";
import { useProcurementWrite } from "./actionError";

type Action = "submit" | "cancel" | "approve" | "reject";

export function RequisitionActions({
  requisition,
  canSubmit,
  canCancel,
  canDecide,
}: {
  readonly requisition: PurchaseRequisition;
  readonly canSubmit: boolean;
  readonly canCancel: boolean;
  readonly canDecide: boolean;
}) {
  const t = useText();
  const setStatus = useSetRequisitionStatus();
  const decide = useDecideRequisition();
  const { online, busy, error, setError, save } = useProcurementWrite();
  const [action, setAction] = useState<Action | null>(null);
  const trigger = useRef<HTMLButtonElement | null>(null);
  const rowHeading = useRef<HTMLHeadingElement | null>(null);

  const { status, id: requisitionId } = requisition;
  const allowed: Record<Action, boolean> = {
    submit: canSubmit && status === "draft",
    cancel: canCancel && (status === "draft" || status === "submitted"),
    approve: canDecide && status === "submitted",
    reject: canDecide && status === "submitted",
  };
  const visible = (Object.keys(allowed) as Action[]).filter((key) => allowed[key]);

  function close() {
    setAction(null);
    requestAnimationFrame(() => {
      if (trigger.current?.isConnected && !trigger.current.disabled) trigger.current.focus();
      else rowHeading.current?.focus();
    });
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!action || !allowed[action]) return;
    if (action === "submit" || action === "cancel") {
      const status = action === "submit" ? "submitted" : "cancelled";
      void save(async () => {
        await setStatus.mutateAsync({ requisitionId, input: { status } });
        close();
      });
      return;
    }

    const note = formField(new FormData(event.currentTarget), "note") || null;
    const parsed = PurchaseRequisitionDecisionInputSchema.safeParse({
      decision: action === "approve" ? "approved" : "rejected",
      note,
    });
    if (!parsed.success) {
      setError("m58.requisitionAction.noteRequired");
      return;
    }
    void save(async () => {
      await decide.mutateAsync({ requisitionId, input: parsed.data });
      close();
    });
  }

  return (
    <>
      <div className="flex flex-wrap gap-2">
        {visible.map((key) => (
          <Button
            key={key}
            variant="secondary"
            className="min-h-14"
            disabled={!online || busy}
            onClick={(event) => {
              trigger.current = event.currentTarget;
              rowHeading.current = event.currentTarget.closest("li")?.querySelector("h3") ?? null;
              setError(null);
              setAction(key);
            }}
          >
            {t(`m58.requisitionAction.${key}`)}
          </Button>
        ))}
      </div>
      <Modal
        className="[&>div:first-child>button]:min-h-14 [&>div:first-child>button]:min-w-14"
        open={action !== null}
        onOpenChange={(next) => !next && !busy && close()}
        title={t(`m58.requisitionAction.${action ?? "submit"}`)}
        description={t(`m58.requisitionAction.${action ?? "submit"}Confirm`)}
      >
        <form noValidate onSubmit={submit} className="space-y-3">
          {action === "reject" && (
            <Textarea
              name="note"
              label={t("m58.requisitionAction.note")}
              maxLength={500}
              required
              disabled={busy || !online}
              error={error === "m58.requisitionAction.noteRequired" ? t(error) : undefined}
            />
          )}
          {!online && <p role="status">{t("m58.action.offline")}</p>}
          {error && error !== "m58.requisitionAction.noteRequired" && (
            <p role="alert" className="text-body-sm text-danger-text">
              {t(error)}
            </p>
          )}
          <Button
            type="submit"
            className="min-h-14"
            disabled={!online || busy || !action || !allowed[action]}
          >
            {t("m58.action.confirm")}
          </Button>
        </form>
      </Modal>
    </>
  );
}
