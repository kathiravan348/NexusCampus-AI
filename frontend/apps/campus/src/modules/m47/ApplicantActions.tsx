import {
  ApplicantRejectionReasonSchema,
  type ApplicantRejectionReason,
  type ApplicantStage,
} from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useMoveApplicantStage } from "@nexus/services";
import { Button, Modal, Select } from "@nexus/ui-core";
import { useState, type FormEvent } from "react";
import { useOnline } from "../../app/RouteGuard";
import { camel } from "../m38/SupportPlanList";
import { m47ErrorKey, useM47Permission } from "./actionError";

export const STAGE_TONE = {
  applied: "neutral",
  screening: "info",
  interview: "info",
  offer: "warning",
  hired: "success",
  rejected: "danger",
  withdrawn: "neutral",
} as const;

const NEXT_STAGE: Readonly<Partial<Record<ApplicantStage, Exclude<ApplicantStage, "applied">>>> = {
  applied: "screening",
  screening: "interview",
  interview: "offer",
  offer: "hired",
};

function RejectForm({
  applicantId,
  onClose,
  onSuccess,
}: {
  readonly applicantId: string;
  readonly onClose: () => void;
  readonly onSuccess: () => void;
}) {
  const t = useText();
  const online = useOnline();
  const move = useMoveApplicantStage();
  const [reason, setReason] = useState<ApplicantRejectionReason | "">("");
  const [fieldError, setFieldError] = useState<MessageKey | null>(null);
  const [submitError, setSubmitError] = useState<MessageKey | null>(null);

  const options = ApplicantRejectionReasonSchema.options.map((value) => ({
    value,
    label: t(`m47.rejectionReason.${camel(value)}`),
  }));

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!online) {
      setSubmitError("m47.action.offline");
      return;
    }
    if (reason === "") {
      setFieldError("m47.reject.reasonRequired");
      return;
    }
    setFieldError(null);
    setSubmitError(null);
    try {
      await move.mutateAsync({
        applicantId,
        input: { stage: "rejected", rejectionReason: reason },
      });
      onClose();
      onSuccess();
    } catch (err) {
      setSubmitError(m47ErrorKey(err, "m47.applicant.conflict"));
    }
  }

  return (
    <form noValidate onSubmit={(event) => void handleSubmit(event)} className="space-y-4">
      <Select
        label={t("m47.reject.reason")}
        placeholder={t("m47.reject.placeholder")}
        options={options}
        value={reason}
        required
        onChange={(event) => {
          setReason(event.target.value as ApplicantRejectionReason | "");
          setFieldError(null);
          setSubmitError(null);
        }}
        {...(fieldError ? { error: t(fieldError) } : {})}
      />
      {!online && <p className="text-body-sm text-text-secondary">{t("m47.action.offline")}</p>}
      {submitError && (
        <p role="alert" className="text-body-sm text-danger-text">
          {t(submitError)}
        </p>
      )}
      <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
        <Button
          variant="secondary"
          className="min-h-11"
          disabled={move.isPending}
          onClick={onClose}
        >
          {t("common.cancel")}
        </Button>
        <Button
          type="submit"
          variant="danger"
          className="min-h-11"
          disabled={!online || move.isPending}
        >
          {move.isPending ? t("m47.action.saving") : t("m47.reject.submit")}
        </Button>
      </div>
    </form>
  );
}

export interface ApplicantActionsProps {
  readonly applicantId: string;
  readonly stage: ApplicantStage;
  readonly hasAcceptedOffer: boolean;
  readonly onNotice: (key: MessageKey) => void;
}

/**
 * Online-only applicant stage controls: advance one step (Hire only when an offer is accepted),
 * reject with a required reason, or mark withdrawn. Hidden for terminal stages or without
 * `m47.recruitment.manage` (D163).
 */
export function ApplicantActions({
  applicantId,
  stage,
  hasAcceptedOffer,
  onNotice,
}: ApplicantActionsProps) {
  const t = useText();
  const online = useOnline();
  const canManage = useM47Permission("m47.recruitment.manage");
  const move = useMoveApplicantStage();
  const [rejectOpen, setRejectOpen] = useState(false);
  const [withdrawOpen, setWithdrawOpen] = useState(false);
  const [moveError, setMoveError] = useState<MessageKey | null>(null);
  const [withdrawError, setWithdrawError] = useState<MessageKey | null>(null);

  const nextStage = NEXT_STAGE[stage];
  if (!canManage || !nextStage) return null;

  const canAdvance = nextStage !== "hired" || hasAcceptedOffer;

  async function handleAdvance(target: Exclude<ApplicantStage, "applied">) {
    if (!online) {
      setMoveError("m47.action.offline");
      return;
    }
    setMoveError(null);
    try {
      await move.mutateAsync({
        applicantId,
        input: { stage: target, rejectionReason: null },
      });
      onNotice("m47.applicant.stageMoved");
    } catch (err) {
      setMoveError(m47ErrorKey(err, "m47.applicant.conflict"));
    }
  }

  async function handleWithdraw() {
    if (!online) {
      setWithdrawError("m47.action.offline");
      return;
    }
    setWithdrawError(null);
    try {
      await move.mutateAsync({
        applicantId,
        input: { stage: "withdrawn", rejectionReason: null },
      });
      setWithdrawOpen(false);
      onNotice("m47.applicant.withdrawn");
    } catch (err) {
      setWithdrawError(m47ErrorKey(err, "m47.applicant.conflict"));
    }
  }

  return (
    <div className="space-y-2 pt-2">
      <div className="flex flex-wrap items-center gap-2">
        {canAdvance && (
          <Button
            variant="primary"
            className="min-h-11"
            disabled={!online || move.isPending}
            onClick={() => void handleAdvance(nextStage)}
          >
            {move.isPending
              ? t("m47.action.saving")
              : nextStage === "hired"
                ? t("m47.applicant.hire")
                : t("m47.applicant.moveTo", { stage: t(`m47.stage.${nextStage}`) })}
          </Button>
        )}

        <Modal
          open={rejectOpen}
          onOpenChange={setRejectOpen}
          trigger={
            <Button variant="secondary" className="min-h-11" disabled={!online || move.isPending}>
              {t("m47.reject.open")}
            </Button>
          }
          title={t("m47.reject.title")}
          description={t("m47.reject.description")}
        >
          {rejectOpen && (
            <RejectForm
              applicantId={applicantId}
              onClose={() => setRejectOpen(false)}
              onSuccess={() => onNotice("m47.applicant.rejected")}
            />
          )}
        </Modal>

        <Modal
          open={withdrawOpen}
          onOpenChange={(next) => {
            setWithdrawOpen(next);
            if (!next) setWithdrawError(null);
          }}
          trigger={
            <Button variant="secondary" className="min-h-11" disabled={!online || move.isPending}>
              {t("m47.withdraw.open")}
            </Button>
          }
          title={t("m47.withdraw.title")}
          description={t("m47.withdraw.confirm")}
        >
          <div className="space-y-4">
            {!online && (
              <p className="text-body-sm text-text-secondary">{t("m47.action.offline")}</p>
            )}
            {withdrawError && (
              <p role="alert" className="text-body-sm text-danger-text">
                {t(withdrawError)}
              </p>
            )}
            <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
              <Button
                variant="secondary"
                className="min-h-11"
                disabled={move.isPending}
                onClick={() => setWithdrawOpen(false)}
              >
                {t("common.cancel")}
              </Button>
              <Button
                variant="danger"
                className="min-h-11"
                disabled={!online || move.isPending}
                onClick={() => void handleWithdraw()}
              >
                {move.isPending ? t("m47.action.saving") : t("m47.withdraw.submit")}
              </Button>
            </div>
          </div>
        </Modal>
      </div>
      {!online && <p className="text-body-sm text-text-secondary">{t("m47.action.offline")}</p>}
      {moveError && (
        <p role="alert" className="text-body-sm text-danger-text">
          {t(moveError)}
        </p>
      )}
    </div>
  );
}
