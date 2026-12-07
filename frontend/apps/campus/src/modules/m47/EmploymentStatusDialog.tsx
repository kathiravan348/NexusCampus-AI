import {
  IsoDateSchema,
  LeftReasonSchema,
  type EmploymentStatus,
  type LeftReason,
} from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useSetEmploymentStatus } from "@nexus/services";
import { Button, Input, Modal, Select } from "@nexus/ui-core";
import { useState, type FormEvent } from "react";
import { useOnline } from "../../app/RouteGuard";
import { camel } from "../m38/SupportPlanList";
import { m47ErrorKey, useM47Permission } from "./actionError";

const NEXT_STATUSES: Readonly<Record<EmploymentStatus, readonly EmploymentStatus[]>> = {
  onboarding: ["active"],
  active: ["on_notice", "left"],
  on_notice: ["left"],
  left: [],
};

function StatusForm({
  staffEmploymentId,
  startDate,
  nextStatuses,
  onClose,
  onSuccess,
}: {
  readonly staffEmploymentId: string;
  readonly startDate: string;
  readonly nextStatuses: readonly EmploymentStatus[];
  readonly onClose: () => void;
  readonly onSuccess: () => void;
}) {
  const t = useText();
  const online = useOnline();
  const setStatus = useSetEmploymentStatus();
  const [nextStatus, setNextStatus] = useState<EmploymentStatus>(nextStatuses[0]!);
  const [leftReason, setLeftReason] = useState<LeftReason | "">("");
  const [endDate, setEndDate] = useState("");
  const [reasonError, setReasonError] = useState<MessageKey | null>(null);
  const [endDateError, setEndDateError] = useState<MessageKey | null>(null);
  const [submitError, setSubmitError] = useState<MessageKey | null>(null);

  const statusOptions = nextStatuses.map((value) => ({
    value,
    label: t(`m47.employmentStatus.${camel(value)}`),
  }));

  const reasonOptions = LeftReasonSchema.options.map((value) => ({
    value,
    label: t(`m47.leftReason.${camel(value)}`),
  }));

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!online) {
      setSubmitError("m47.action.offline");
      return;
    }

    let valid = true;
    if (nextStatus === "left") {
      if (leftReason === "") {
        setReasonError("m47.employment.reasonRequired");
        valid = false;
      } else {
        setReasonError(null);
      }

      if (!IsoDateSchema.safeParse(endDate).success) {
        setEndDateError("m47.employment.endDateRequired");
        valid = false;
      } else if (endDate < startDate) {
        setEndDateError("m47.employment.endDateBeforeStart");
        valid = false;
      } else {
        setEndDateError(null);
      }
    }

    if (!valid) return;

    setSubmitError(null);
    try {
      await setStatus.mutateAsync({
        staffEmploymentId,
        input:
          nextStatus === "left"
            ? { status: "left", leftReason: leftReason as LeftReason, endDate }
            : { status: nextStatus, leftReason: null, endDate: null },
      });
      onClose();
      onSuccess();
    } catch (err) {
      setSubmitError(m47ErrorKey(err, "m47.employment.conflict"));
    }
  }

  return (
    <form noValidate onSubmit={(event) => void handleSubmit(event)} className="space-y-4">
      <Select
        label={t("m47.employment.statusField")}
        options={statusOptions}
        value={nextStatus}
        required
        className="min-h-11"
        onChange={(event) => {
          const chosen = event.target.value as EmploymentStatus;
          setNextStatus(chosen);
          if (chosen !== "left") {
            setLeftReason("");
            setEndDate("");
            setReasonError(null);
            setEndDateError(null);
          }
          setSubmitError(null);
        }}
      />
      {nextStatus === "left" && (
        <>
          <Select
            label={t("m47.employment.reasonField")}
            placeholder={t("m47.employment.reasonPlaceholder")}
            options={reasonOptions}
            value={leftReason}
            required
            className="min-h-11"
            onChange={(event) => {
              setLeftReason(event.target.value as LeftReason | "");
              setReasonError(null);
              setSubmitError(null);
            }}
            {...(reasonError ? { error: t(reasonError) } : {})}
          />
          <Input
            type="date"
            label={t("m47.employment.endDateField")}
            value={endDate}
            min={startDate}
            required
            className="min-h-11"
            onChange={(event) => {
              setEndDate(event.target.value);
              setEndDateError(null);
              setSubmitError(null);
            }}
            {...(endDateError ? { error: t(endDateError) } : {})}
          />
        </>
      )}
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
          disabled={setStatus.isPending}
          onClick={onClose}
        >
          {t("common.cancel")}
        </Button>
        <Button
          type="submit"
          variant={nextStatus === "left" ? "danger" : "primary"}
          className="min-h-11"
          disabled={!online || setStatus.isPending}
        >
          {setStatus.isPending ? t("m47.action.saving") : t("m47.employment.submit")}
        </Button>
      </div>
    </form>
  );
}

export interface EmploymentStatusDialogProps {
  readonly staffEmploymentId: string;
  readonly status: EmploymentStatus;
  readonly startDate: string;
  readonly describedBy?: string;
  readonly onNotice: (key: MessageKey) => void;
}

/**
 * Online-only dialog to advance a staff employment record along its allowed transitions
 * (onboarding -> active -> on_notice -> left, with required reason and end date for left).
 * Hidden for `left` records or without `m47.staff.manage` (D163).
 */
export function EmploymentStatusDialog({
  staffEmploymentId,
  status,
  startDate,
  describedBy,
  onNotice,
}: EmploymentStatusDialogProps) {
  const t = useText();
  const online = useOnline();
  const canManage = useM47Permission("m47.staff.manage");
  const [open, setOpen] = useState(false);

  const nextStatuses = NEXT_STATUSES[status];
  if (!canManage || nextStatuses.length === 0) return null;

  return (
    <div className="space-y-1 shrink-0">
      <Modal
        open={open}
        onOpenChange={setOpen}
        trigger={
          <Button
            variant="secondary"
            className="min-h-11 shrink-0"
            disabled={!online}
            {...(describedBy ? { "aria-describedby": describedBy } : {})}
          >
            {t("m47.employment.changeStatus")}
          </Button>
        }
        title={t("m47.employment.title")}
        description={t("m47.employment.description")}
      >
        {open && (
          <StatusForm
            staffEmploymentId={staffEmploymentId}
            startDate={startDate}
            nextStatuses={nextStatuses}
            onClose={() => setOpen(false)}
            onSuccess={() => onNotice("m47.employment.updated")}
          />
        )}
      </Modal>
      {!online && <p className="text-body-sm text-text-secondary">{t("m47.action.offline")}</p>}
    </div>
  );
}
