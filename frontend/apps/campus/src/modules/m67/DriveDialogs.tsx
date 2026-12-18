import {
  PlacementDriveInputSchema,
  PlacementDriveModeSchema,
  PlacementDrivePatchSchema,
  type PlacementDrive,
  type PlacementDriveMode,
  type PlacementDriveStatus,
  type Recruiter,
} from "@nexus/contracts";
import { formatMoney, isPseudoLocale, SOURCE_LOCALE, useText, type MessageKey } from "@nexus/i18n";
import { useCreateDrive, useLocaleSettings, useUpdateDrive } from "@nexus/services";
import { Button, Input, Modal, Select } from "@nexus/ui-core";
import { useMemo, useState, type FormEvent } from "react";
import { useOnline } from "../../app/RouteGuard";
import { useRuntime } from "../../app/TenantRuntime";
import { camel } from "../m38/SupportPlanList";
import {
  buildDriveDraft,
  m67ErrorKey,
  mapDriveServerErrors,
  parseIntOrNull,
  toLocalDateTimeInput,
  useM67Permission,
  type DriveFieldErrors,
  type DriveFieldName,
  type DriveFormDraft,
} from "./actionError";

type StepTarget = "open" | "closed" | "completed";
const NEXT_STATUS: Readonly<Partial<Record<PlacementDriveStatus, StepTarget>>> = {
  draft: "open",
  open: "closed",
  closed: "completed",
};
const STEP_LABEL: Readonly<Record<StepTarget, MessageKey>> = {
  open: "m67.drive.step.open",
  closed: "m67.drive.step.close",
  completed: "m67.drive.step.complete",
};
const STEP_NOTICE: Readonly<Record<StepTarget, MessageKey>> = {
  open: "m67.drive.openedNotice",
  closed: "m67.drive.closedNotice",
  completed: "m67.drive.completedNotice",
};

function DriveForm({
  drive,
  recruiters,
  onClose,
  onSuccess,
}: {
  readonly drive?: PlacementDrive;
  readonly recruiters?: readonly Recruiter[];
  readonly onClose: () => void;
  readonly onSuccess: (key: MessageKey) => void;
}) {
  const t = useText();
  const online = useOnline();
  const { locale } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const settings = useLocaleSettings();
  const createDrive = useCreateDrive();
  const updateDrive = useUpdateDrive();
  const pending = createDrive.isPending || updateDrive.isPending;

  const activeRecruiters = useMemo(
    () => (recruiters ?? []).filter((r) => r.status === "active"),
    [recruiters],
  );
  const [draft, setDraft] = useState<DriveFormDraft>(() => ({
    recruiterId: drive?.recruiterId ?? "",
    title: drive?.title ?? "",
    rolesText: drive?.roles.join(", ") ?? "",
    mode: drive?.mode ?? "on_campus",
    opensAt: toLocalDateTimeInput(drive ? drive.opensAt : 1),
    closesAt: toLocalDateTimeInput(drive ? drive.closesAt : 72),
    roundsText: drive?.rounds.join(", ") ?? "Aptitude, Interview",
    ctcMinText: drive?.ctcMin != null ? String(drive.ctcMin) : "",
    ctcMaxText: drive?.ctcMax != null ? String(drive.ctcMax) : "",
    currency: drive?.currency ?? settings.data?.currency ?? "GBP",
    minGradePct:
      drive?.eligibility.minGradePointBps != null
        ? String(drive.eligibility.minGradePointBps / 100)
        : "",
    yearsText: drive?.eligibility.graduationYears.join(", ") ?? "",
  }));
  const [fieldErrors, setFieldErrors] = useState<DriveFieldErrors>({});
  const [submitError, setSubmitError] = useState<MessageKey | null>(null);

  const patch = <K extends keyof DriveFormDraft>(k: K, v: DriveFormDraft[K]) =>
    setDraft((prev) => ({ ...prev, [k]: v }));
  const err = (k: DriveFieldName) => (fieldErrors[k] ? { error: t(fieldErrors[k]) } : {});
  const effectiveRecruiterId = draft.recruiterId || activeRecruiters[0]?.id || "";
  const cleanCur = draft.currency.trim().toUpperCase();
  const ctcPreview = /^[A-Z]{3}$/.test(cleanCur)
    ? [parseIntOrNull(draft.ctcMinText), parseIntOrNull(draft.ctcMaxText)]
        .filter((v): v is number => v !== null && !Number.isNaN(v))
        .map((v) => formatMoney(v, cleanCur, safeLocale))
        .join(" – ") || null
    : null;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!online) return setSubmitError("m67.action.offline");
    const built = buildDriveDraft({ ...draft, recruiterId: effectiveRecruiterId }, drive);
    if (!built.payload) return (setFieldErrors(built.errors), setSubmitError(null));

    setFieldErrors({});
    setSubmitError(null);
    try {
      if (drive) {
        const parsed = PlacementDrivePatchSchema.safeParse(built.payload);
        if (!parsed.success) return setSubmitError("m67.action.invalid");
        await updateDrive.mutateAsync({ driveId: drive.id, input: parsed.data });
        onClose();
        onSuccess("m67.drive.updated");
      } else {
        const parsed = PlacementDriveInputSchema.safeParse({
          ...built.payload,
          recruiterId: effectiveRecruiterId,
        });
        if (!parsed.success) return setSubmitError("m67.action.invalid");
        await createDrive.mutateAsync(parsed.data);
        onClose();
        onSuccess("m67.drive.added");
      }
    } catch (e) {
      const next = mapDriveServerErrors(e);
      if (Object.keys(next).length > 0) return (setFieldErrors(next), setSubmitError(null));
      setSubmitError(m67ErrorKey(e));
    }
  }

  const modeOptions = PlacementDriveModeSchema.options.map((v) => ({
    value: v,
    label: t(`m67.drive.mode.${camel(v)}`),
  }));
  const recOptions = activeRecruiters.map((r) => ({ value: r.id, label: r.name }));

  return (
    <form noValidate onSubmit={(e) => void handleSubmit(e)} className="space-y-3">
      {!drive && (
        <Select
          label={t("m67.drive.form.recruiter")}
          options={recOptions}
          value={effectiveRecruiterId}
          required
          className="min-h-11"
          onChange={(e) => patch("recruiterId", e.target.value)}
          {...err("recruiterId")}
        />
      )}
      <Input
        label={t("m67.drive.form.title")}
        value={draft.title}
        required
        className="min-h-11"
        onChange={(e) => patch("title", e.target.value)}
        {...err("title")}
      />
      <div className="grid gap-3 sm:grid-cols-2">
        <Input
          label={t("m67.drive.form.roles")}
          value={draft.rolesText}
          required
          className="min-h-11"
          onChange={(e) => patch("rolesText", e.target.value)}
          {...err("roles")}
        />
        <Select
          label={t("m67.drive.form.mode")}
          options={modeOptions}
          value={draft.mode}
          className="min-h-11"
          onChange={(e) => patch("mode", e.target.value as PlacementDriveMode)}
        />
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Input
          type="datetime-local"
          label={t("m67.drive.form.opensAt")}
          value={draft.opensAt}
          required
          className="min-h-11"
          onChange={(e) => patch("opensAt", e.target.value)}
          {...err("opensAt")}
        />
        <Input
          type="datetime-local"
          label={t("m67.drive.form.closesAt")}
          value={draft.closesAt}
          required
          className="min-h-11"
          onChange={(e) => patch("closesAt", e.target.value)}
          {...err("closesAt")}
        />
      </div>
      <Input
        label={t("m67.drive.form.rounds")}
        value={draft.roundsText}
        required
        className="min-h-11"
        onChange={(e) => patch("roundsText", e.target.value)}
        {...err("rounds")}
      />
      <div className="grid gap-3 sm:grid-cols-3">
        <Input
          type="number"
          min={0}
          label={t("m67.drive.form.ctcMin")}
          value={draft.ctcMinText}
          className="min-h-11"
          onChange={(e) => patch("ctcMinText", e.target.value)}
        />
        <Input
          type="number"
          min={0}
          label={t("m67.drive.form.ctcMax")}
          value={draft.ctcMaxText}
          className="min-h-11"
          onChange={(e) => patch("ctcMaxText", e.target.value)}
          {...err("ctcMax")}
        />
        <Input
          label={t("m67.drive.form.currency")}
          value={draft.currency}
          className="min-h-11"
          onChange={(e) => patch("currency", e.target.value)}
          {...err("currency")}
        />
      </div>
      {ctcPreview && (
        <p className="text-body-sm text-text-secondary">
          {t("m67.drive.form.ctcPreview", { amount: ctcPreview })}
        </p>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <Input
          type="number"
          min={0}
          max={100}
          label={t("m67.drive.form.minGrade")}
          value={draft.minGradePct}
          className="min-h-11"
          onChange={(e) => patch("minGradePct", e.target.value)}
        />
        <Input
          label={t("m67.drive.form.graduationYears")}
          value={draft.yearsText}
          className="min-h-11"
          onChange={(e) => patch("yearsText", e.target.value)}
        />
      </div>
      {submitError && (
        <p role="alert" className="text-body-sm text-danger-text">
          {t(submitError)}
        </p>
      )}
      <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
        <Button
          type="button"
          variant="secondary"
          className="min-h-11"
          disabled={pending}
          onClick={onClose}
        >
          {t("common.cancel")}
        </Button>
        <Button type="submit" variant="primary" className="min-h-11" disabled={!online || pending}>
          {pending ? t("m67.action.saving") : t("m67.drive.form.save")}
        </Button>
      </div>
    </form>
  );
}

/** Online-only add placement drive dialog (`m67.placement.manage`, active recruiters only). */
export function AddDriveDialog({
  recruiters,
  onNotice,
}: {
  readonly recruiters: readonly Recruiter[];
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const online = useOnline();
  const canManage = useM67Permission("m67.placement.manage");
  const [open, setOpen] = useState(false);
  if (!canManage) return null;
  const trigger = (
    <Button type="button" variant="primary" className="min-h-11" disabled={!online}>
      {t("m67.drive.add")}
    </Button>
  );
  return (
    <Modal open={open} onOpenChange={setOpen} trigger={trigger} title={t("m67.drive.addTitle")}>
      {open && (
        <DriveForm recruiters={recruiters} onClose={() => setOpen(false)} onSuccess={onNotice} />
      )}
    </Modal>
  );
}

/** Per-drive Edit (draft/open) and next status step controls (`m67.placement.manage`). */
export function DriveActions({
  drive,
  onNotice,
}: {
  readonly drive: PlacementDrive;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const online = useOnline();
  const canManage = useM67Permission("m67.placement.manage");
  const updateDrive = useUpdateDrive();
  const [editOpen, setEditOpen] = useState(false);
  const [confirmClose, setConfirmClose] = useState(false);
  const [error, setError] = useState<MessageKey | null>(null);
  if (!canManage) return null;

  const canEdit = drive.status === "draft" || drive.status === "open";
  const nextStatus = NEXT_STATUS[drive.status];
  async function advanceStatus(target: StepTarget) {
    if (!online) return setError("m67.action.offline");
    setError(null);
    try {
      await updateDrive.mutateAsync({ driveId: drive.id, input: { status: target } });
      setConfirmClose(false);
      onNotice(STEP_NOTICE[target]);
    } catch (e) {
      setError(m67ErrorKey(e));
    }
  }

  const editTrigger = (
    <Button type="button" variant="secondary" size="sm" className="min-h-11" disabled={!online}>
      {t("m67.action.edit")}
    </Button>
  );
  return (
    <div className="flex flex-wrap items-center gap-2">
      {canEdit && (
        <Modal
          open={editOpen}
          onOpenChange={setEditOpen}
          trigger={editTrigger}
          title={t("m67.drive.editTitle")}
        >
          {editOpen && (
            <DriveForm drive={drive} onClose={() => setEditOpen(false)} onSuccess={onNotice} />
          )}
        </Modal>
      )}
      {nextStatus && (
        <Button
          type="button"
          variant={nextStatus === "closed" ? "danger" : "primary"}
          size="sm"
          className="min-h-11"
          disabled={!online || updateDrive.isPending}
          onClick={() =>
            nextStatus === "closed"
              ? (setError(null), setConfirmClose(true))
              : void advanceStatus(nextStatus)
          }
        >
          {t(STEP_LABEL[nextStatus])}
        </Button>
      )}
      {error && !confirmClose && (
        <p role="alert" className="text-body-sm text-danger-text">
          {t(error)}
        </p>
      )}
      <Modal
        open={confirmClose}
        onOpenChange={(n) => (setConfirmClose(n), setError(null))}
        title={t("m67.drive.closeTitle")}
        description={t("m67.drive.closeDescription")}
      >
        <div className="space-y-3">
          {error && (
            <p role="alert" className="text-body-sm text-danger-text">
              {t(error)}
            </p>
          )}
          <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
            <Button
              type="button"
              variant="secondary"
              className="min-h-11"
              disabled={updateDrive.isPending}
              onClick={() => setConfirmClose(false)}
            >
              {t("common.cancel")}
            </Button>
            <Button
              type="button"
              variant="danger"
              className="min-h-11"
              disabled={!online || updateDrive.isPending}
              onClick={() => void advanceStatus("closed")}
            >
              {updateDrive.isPending ? t("m67.action.saving") : t("m67.drive.step.close")}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
