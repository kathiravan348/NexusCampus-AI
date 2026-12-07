import {
  StaffLeaveRequestInputSchema,
  type LeaveType,
  type StaffLeaveRequestInput,
} from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useApplyLeave } from "@nexus/services";
import { Button, Checkbox, Input, Modal, Select, Textarea } from "@nexus/ui-core";
import { useState, type FormEvent } from "react";
import { useOnline } from "../../app/RouteGuard";
import { camel } from "../m38/SupportPlanList";
import { m49ErrorKey, useM49Permission } from "./actionError";

const REASON_MAX = 500;
const HALF_DAY_OPTIONS: readonly StaffLeaveRequestInput["halfDay"][] = [
  "none",
  "first_half",
  "second_half",
];

type FieldErrors = {
  readonly leaveTypeId?: MessageKey;
  readonly from?: MessageKey;
  readonly to?: MessageKey;
  readonly reason?: MessageKey;
};

function LeaveApplyForm({
  leaveTypes,
  onClose,
  onSuccess,
}: {
  readonly leaveTypes: readonly LeaveType[];
  readonly onClose: () => void;
  readonly onSuccess: () => void;
}) {
  const t = useText();
  const online = useOnline();
  const apply = useApplyLeave();
  const [leaveTypeId, setLeaveTypeId] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [halfDay, setHalfDay] = useState<StaffLeaveRequestInput["halfDay"]>("none");
  const [reason, setReason] = useState("");
  const [coverNeeded, setCoverNeeded] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [submitError, setSubmitError] = useState<MessageKey | null>(null);

  const activeTypes = leaveTypes.filter((row) => row.active);
  const selectedType = activeTypes.find((row) => row.id === leaveTypeId) ?? null;
  const showHalfDay = from !== "" && from === to && (selectedType?.halfDayAllowed ?? true);
  const effectiveHalfDay: StaffLeaveRequestInput["halfDay"] = showHalfDay ? halfDay : "none";

  const typeOptions = activeTypes.map((row) => ({ value: row.id, label: row.name }));
  const halfDayOptions = HALF_DAY_OPTIONS.map((value) => ({
    value,
    label: t(`m49.halfDay.${camel(value)}`),
  }));

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!online) {
      setSubmitError("m49.action.offline");
      return;
    }

    const trimmedReason = reason.trim();
    const errors: {
      leaveTypeId?: MessageKey;
      from?: MessageKey;
      to?: MessageKey;
      reason?: MessageKey;
    } = {};

    if (leaveTypeId === "") errors.leaveTypeId = "m49.apply.leaveTypeRequired";
    if (from === "") errors.from = "m49.apply.fromRequired";
    if (to === "") errors.to = "m49.apply.toRequired";
    if (from !== "" && to !== "" && to < from) errors.to = "m49.apply.toBeforeFrom";
    if (trimmedReason.length > REASON_MAX) errors.reason = "m49.apply.reasonTooLong";

    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      setSubmitError(null);
      return;
    }

    const parsed = StaffLeaveRequestInputSchema.safeParse({
      leaveTypeId,
      from,
      to,
      halfDay: effectiveHalfDay,
      reason: trimmedReason.length > 0 ? trimmedReason : null,
      coverNeeded,
    });
    if (!parsed.success) {
      setSubmitError("m49.action.invalid");
      return;
    }

    setFieldErrors({});
    setSubmitError(null);
    try {
      await apply.mutateAsync(parsed.data);
      onClose();
      onSuccess();
    } catch (err) {
      setSubmitError(m49ErrorKey(err, "m49.apply.conflict"));
    }
  }

  return (
    <form noValidate onSubmit={(event) => void handleSubmit(event)} className="space-y-4">
      <Select
        label={t("m49.apply.leaveType")}
        placeholder={t("m49.apply.leaveTypePlaceholder")}
        options={typeOptions}
        value={leaveTypeId}
        required
        className="min-h-11"
        onChange={(event) => {
          setLeaveTypeId(event.target.value);
          setFieldErrors((prev) => ({ ...prev, leaveTypeId: undefined }));
          setSubmitError(null);
        }}
        {...(fieldErrors.leaveTypeId ? { error: t(fieldErrors.leaveTypeId) } : {})}
      />

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Input
          type="date"
          label={t("m49.apply.from")}
          value={from}
          required
          className="min-h-11"
          onChange={(event) => {
            setFrom(event.target.value);
            setFieldErrors((prev) => ({ ...prev, from: undefined, to: undefined }));
            setSubmitError(null);
          }}
          {...(fieldErrors.from ? { error: t(fieldErrors.from) } : {})}
        />
        <Input
          type="date"
          label={t("m49.apply.to")}
          value={to}
          required
          className="min-h-11"
          onChange={(event) => {
            setTo(event.target.value);
            setFieldErrors((prev) => ({ ...prev, to: undefined }));
            setSubmitError(null);
          }}
          {...(fieldErrors.to ? { error: t(fieldErrors.to) } : {})}
        />
      </div>

      {showHalfDay && (
        <Select
          label={t("m49.apply.halfDay")}
          options={halfDayOptions}
          value={halfDay}
          className="min-h-11"
          onChange={(event) => {
            setHalfDay(event.target.value as StaffLeaveRequestInput["halfDay"]);
            setSubmitError(null);
          }}
        />
      )}

      <Textarea
        label={t("m49.apply.reason")}
        description={t("m49.apply.reasonHint")}
        value={reason}
        maxLength={REASON_MAX}
        onChange={(event) => {
          setReason(event.target.value);
          setFieldErrors((prev) => ({ ...prev, reason: undefined }));
          setSubmitError(null);
        }}
        {...(fieldErrors.reason ? { error: t(fieldErrors.reason) } : {})}
      />

      <Checkbox
        label={t("m49.apply.coverNeeded")}
        checked={coverNeeded}
        onCheckedChange={(value) => setCoverNeeded(value === true)}
        containerClassName="min-h-11 justify-center"
      />

      {!online && <p className="text-body-sm text-text-secondary">{t("m49.action.offline")}</p>}
      {submitError && (
        <p role="alert" className="text-body-sm text-danger-text">
          {t(submitError)}
        </p>
      )}

      <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
        <Button
          variant="secondary"
          className="min-h-11"
          disabled={apply.isPending}
          onClick={onClose}
        >
          {t("common.cancel")}
        </Button>
        <Button
          type="submit"
          variant="primary"
          className="min-h-11"
          disabled={!online || apply.isPending}
        >
          {apply.isPending ? t("m49.action.saving") : t("m49.apply.submit")}
        </Button>
      </div>
    </form>
  );
}

export interface LeaveApplyDialogProps {
  readonly leaveTypes: readonly LeaveType[];
  readonly isOwn: boolean;
  readonly ownStaffProfileId: string | null;
  readonly onNotice: (key: MessageKey) => void;
}

/**
 * Online-only leave application modal (`m49.leave.request`, own records only).
 * Disabled offline with "Connect to make changes".
 */
export function LeaveApplyDialog({
  leaveTypes,
  isOwn,
  ownStaffProfileId,
  onNotice,
}: LeaveApplyDialogProps) {
  const t = useText();
  const online = useOnline();
  const canRequest = useM49Permission("m49.leave.request");
  const [open, setOpen] = useState(false);

  if (!canRequest || !isOwn || ownStaffProfileId === null) return null;

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Modal
        open={open}
        onOpenChange={setOpen}
        trigger={
          <Button variant="primary" className="min-h-11" disabled={!online}>
            {t("m49.apply.open")}
          </Button>
        }
        title={t("m49.apply.title")}
        description={t("m49.apply.description")}
      >
        {open && (
          <LeaveApplyForm
            leaveTypes={leaveTypes}
            onClose={() => setOpen(false)}
            onSuccess={() => onNotice("m49.apply.submitted")}
          />
        )}
      </Modal>
      {!online && <p className="text-body-sm text-text-secondary">{t("m49.action.offline")}</p>}
    </div>
  );
}
