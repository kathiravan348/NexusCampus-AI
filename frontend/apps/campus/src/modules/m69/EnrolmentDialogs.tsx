import {
  ExchangeEnrolmentInputSchema,
  ExchangeEnrolmentStatusInputSchema,
  type ExchangeAgreement,
  type ExchangeEnrolment,
  type ExchangeEnrolmentStatus,
} from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useAddExchangeEnrolment, useSetExchangeEnrolmentStatus } from "@nexus/services";
import { Button, Input, Modal, Select } from "@nexus/ui-core";
import { useState, type FormEvent } from "react";
import { useOnline } from "../../app/RouteGuard";
import { camel } from "../m38/SupportPlanList";
import { m69ErrorKey, useLearnerOptions, useM69Permission } from "./actionError";
import { DialogFooter } from "./DialogFooter";

/** Online-only Nominate learner dialog on an active agreement (`m69.international.manage`). */
export function NominateDialog({
  agreement,
  onNotice,
}: {
  readonly agreement: ExchangeAgreement;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const online = useOnline();
  const canManage = useM69Permission("m69.international.manage");
  const [open, setOpen] = useState(false);
  if (!canManage || agreement.status !== "active") return null;

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Modal
        open={open}
        onOpenChange={setOpen}
        trigger={
          <Button type="button" variant="primary" size="sm" className="min-h-11" disabled={!online}>
            {t("m69.enrolment.nominate")}
          </Button>
        }
        title={t("m69.enrolment.nominateTitle")}
      >
        {open && (
          <NominateForm
            agreement={agreement}
            onClose={() => setOpen(false)}
            onSaved={() => (setOpen(false), onNotice("m69.enrolment.saved"))}
          />
        )}
      </Modal>
      {!online && <p className="text-body-sm text-text-secondary">{t("m69.action.offline")}</p>}
    </div>
  );
}

function NominateForm({
  agreement,
  onClose,
  onSaved,
}: {
  readonly agreement: ExchangeAgreement;
  readonly onClose: () => void;
  readonly onSaved: () => void;
}) {
  const t = useText();
  const online = useOnline();
  const learners = useLearnerOptions();
  const nominate = useAddExchangeEnrolment();
  const allowed: readonly ("inbound" | "outbound")[] =
    agreement.direction === "both" ? ["inbound", "outbound"] : [agreement.direction];
  const [learnerId, setLearnerId] = useState("");
  const [direction, setDirection] = useState<"inbound" | "outbound">(allowed[0] ?? "outbound");
  const [term, setTerm] = useState("");
  const [termErr, setTermErr] = useState<MessageKey | null>(null);
  const [error, setError] = useState<MessageKey | null>(null);
  const selected = learnerId || learners[0]?.value || "";

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!online) return setError("m69.action.offline");
    if (!term.trim()) return (setTermErr("m69.enrolment.form.termRequired"), setError(null));
    const parsed = ExchangeEnrolmentInputSchema.safeParse({
      agreementId: agreement.id,
      learnerId: selected,
      direction,
      term: term.trim(),
    });
    if (!parsed.success) return setError("m69.action.invalid");
    setTermErr(null);
    setError(null);
    try {
      await nominate.mutateAsync(parsed.data);
      onSaved();
    } catch (err) {
      setError(m69ErrorKey(err));
    }
  }

  return (
    <form noValidate onSubmit={(e) => void submit(e)} className="space-y-3">
      <Select
        label={t("m69.profile.form.learner")}
        options={learners}
        value={selected}
        onChange={(e) => setLearnerId(e.target.value)}
      />
      <Select
        label={t("m69.enrolment.form.direction")}
        options={allowed.map((v) => ({ value: v, label: t(`m69.exchange.direction.${camel(v)}`) }))}
        value={direction}
        onChange={(e) => setDirection(e.target.value as "inbound" | "outbound")}
      />
      <Input
        label={t("m69.enrolment.form.term")}
        value={term}
        error={termErr ? t(termErr) : undefined}
        onChange={(e) => setTerm(e.target.value)}
      />
      {error && (
        <p role="alert" className="text-body-sm text-danger-text">
          {t(error)}
        </p>
      )}
      <DialogFooter
        online={online}
        pending={nominate.isPending}
        submitKey="m69.enrolment.save"
        onClose={onClose}
      />
    </form>
  );
}

const NEXT_ENROLMENT: Partial<
  Record<
    ExchangeEnrolmentStatus,
    { readonly status: ExchangeEnrolmentStatus; readonly label: MessageKey }
  >
> = {
  nominated: { status: "accepted", label: "m69.enrolment.accept" },
  accepted: { status: "in_progress", label: "m69.enrolment.start" },
  in_progress: { status: "completed", label: "m69.enrolment.complete" },
};

/** Online-only enrolment status steps with withdraw confirmation (`m69.international.manage`). */
export function EnrolmentActions({
  enrolment,
  onNotice,
}: {
  readonly enrolment: ExchangeEnrolment;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const online = useOnline();
  const canManage = useM69Permission("m69.international.manage");
  const setStatus = useSetExchangeEnrolmentStatus();
  const [withdrawOpen, setWithdrawOpen] = useState(false);
  const [error, setError] = useState<MessageKey | null>(null);
  const next = NEXT_ENROLMENT[enrolment.status];
  if (!canManage || !next) return null;

  async function apply(status: ExchangeEnrolmentStatus) {
    if (!online) return setError("m69.action.offline");
    const parsed = ExchangeEnrolmentStatusInputSchema.safeParse({ status });
    if (!parsed.success) return setError("m69.action.invalid");
    setError(null);
    try {
      await setStatus.mutateAsync({ enrolmentId: enrolment.id, input: parsed.data });
      setWithdrawOpen(false);
      onNotice("m69.enrolment.updated");
    } catch (err) {
      setError(m69ErrorKey(err));
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button
        type="button"
        variant="secondary"
        size="sm"
        className="min-h-11"
        disabled={!online || setStatus.isPending}
        onClick={() => void apply(next.status)}
      >
        {t(next.label)}
      </Button>
      <Modal
        open={withdrawOpen}
        onOpenChange={setWithdrawOpen}
        trigger={
          <Button
            type="button"
            variant="danger"
            size="sm"
            className="min-h-11"
            disabled={!online || setStatus.isPending}
          >
            {t("m69.enrolment.withdraw")}
          </Button>
        }
        title={t("m69.enrolment.withdrawTitle")}
      >
        {withdrawOpen && (
          <div className="space-y-3">
            <p className="text-body-sm text-text-secondary">{t("m69.enrolment.withdrawBody")}</p>
            {error && (
              <p role="alert" className="text-body-sm text-danger-text">
                {t(error)}
              </p>
            )}
            <DialogFooter
              online={online}
              pending={setStatus.isPending}
              submitKey="m69.enrolment.confirmWithdraw"
              variant="danger"
              onClose={() => setWithdrawOpen(false)}
              onClick={() => void apply("withdrawn")}
            />
          </div>
        )}
      </Modal>
      {!withdrawOpen && error && (
        <p role="alert" className="text-body-sm text-danger-text">
          {t(error)}
        </p>
      )}
    </div>
  );
}
