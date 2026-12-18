import {
  RecruiterInputSchema,
  RecruiterPatchSchema,
  RecruiterStatusSchema,
  type Recruiter,
  type RecruiterStatus,
} from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useCreateRecruiter, useUpdateRecruiter } from "@nexus/services";
import { Button, Input, Modal, Select } from "@nexus/ui-core";
import { useState, type FormEvent } from "react";
import { useOnline } from "../../app/RouteGuard";
import { camel } from "../m38/SupportPlanList";
import { m67ErrorKey, serverFieldPaths, useM67Permission } from "./actionError";

type FieldName = "name" | "sector" | "website" | "contactName" | "contactEmail";
type FieldErrors = Partial<Record<FieldName, MessageKey>>;

function RecruiterForm({
  recruiter,
  onClose,
  onSuccess,
}: {
  readonly recruiter?: Recruiter;
  readonly onClose: () => void;
  readonly onSuccess: (key: MessageKey) => void;
}) {
  const t = useText();
  const online = useOnline();
  const createRecruiter = useCreateRecruiter();
  const updateRecruiter = useUpdateRecruiter();
  const pending = createRecruiter.isPending || updateRecruiter.isPending;

  const [name, setName] = useState(recruiter?.name ?? "");
  const [sector, setSector] = useState(recruiter?.sector ?? "");
  const [website, setWebsite] = useState(recruiter?.website ?? "");
  const [contactName, setContactName] = useState(recruiter?.contactName ?? "");
  const [contactEmail, setContactEmail] = useState(recruiter?.contactEmail ?? "");
  const [status, setStatus] = useState<RecruiterStatus>(recruiter?.status ?? "active");
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [submitError, setSubmitError] = useState<MessageKey | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!online) return setSubmitError("m67.action.offline");

    const errors: FieldErrors = {};
    if (!name.trim()) errors.name = "m67.recruiter.form.nameRequired";
    if (!sector.trim()) errors.sector = "m67.recruiter.form.sectorRequired";
    const trimmedWebsite = website.trim();
    if (trimmedWebsite && !trimmedWebsite.startsWith("https://")) {
      errors.website = "m67.recruiter.form.websiteInvalid";
    }
    if (!contactName.trim()) errors.contactName = "m67.recruiter.form.contactNameRequired";
    if (!contactEmail.trim()) errors.contactEmail = "m67.recruiter.form.contactEmailRequired";
    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      setSubmitError(null);
      return;
    }

    const base = {
      name: name.trim(),
      sector: sector.trim(),
      website: trimmedWebsite ? trimmedWebsite : null,
      contactName: contactName.trim(),
      contactEmail: contactEmail.trim(),
    };

    setFieldErrors({});
    setSubmitError(null);
    try {
      if (recruiter) {
        const parsed = RecruiterPatchSchema.safeParse({ ...base, status });
        if (!parsed.success) return setSubmitError("m67.action.invalid");
        await updateRecruiter.mutateAsync({ recruiterId: recruiter.id, input: parsed.data });
        onClose();
        onSuccess("m67.recruiter.updated");
      } else {
        const parsed = RecruiterInputSchema.safeParse(base);
        if (!parsed.success) return setSubmitError("m67.action.invalid");
        await createRecruiter.mutateAsync(parsed.data);
        onClose();
        onSuccess("m67.recruiter.added");
      }
    } catch (err) {
      const paths = serverFieldPaths(err);
      const next: FieldErrors = {};
      if (paths.has("name")) next.name = "m67.recruiter.form.nameRequired";
      if (paths.has("sector")) next.sector = "m67.recruiter.form.sectorRequired";
      if (paths.has("website")) next.website = "m67.recruiter.form.websiteInvalid";
      if (paths.has("contactName")) next.contactName = "m67.recruiter.form.contactNameRequired";
      if (paths.has("contactEmail")) next.contactEmail = "m67.recruiter.form.contactEmailRequired";
      if (Object.keys(next).length > 0) return (setFieldErrors(next), setSubmitError(null));
      setSubmitError(m67ErrorKey(err));
    }
  }

  const err = (k: FieldName) => (fieldErrors[k] ? { error: t(fieldErrors[k]) } : {});
  const statusOptions = RecruiterStatusSchema.options.map((v) => ({
    value: v,
    label: t(`m67.recruiter.status.${camel(v)}`),
  }));

  return (
    <form noValidate onSubmit={(event) => void handleSubmit(event)} className="space-y-3">
      <Input
        label={t("m67.recruiter.form.name")}
        value={name}
        required
        className="min-h-11"
        onChange={(e) => setName(e.target.value)}
        {...err("name")}
      />
      <Input
        label={t("m67.recruiter.form.sector")}
        value={sector}
        required
        className="min-h-11"
        onChange={(e) => setSector(e.target.value)}
        {...err("sector")}
      />
      <Input
        type="url"
        label={t("m67.recruiter.form.website")}
        value={website}
        className="min-h-11"
        onChange={(e) => setWebsite(e.target.value)}
        {...err("website")}
      />
      <Input
        label={t("m67.recruiter.form.contactName")}
        value={contactName}
        required
        className="min-h-11"
        onChange={(e) => setContactName(e.target.value)}
        {...err("contactName")}
      />
      <Input
        type="email"
        label={t("m67.recruiter.form.contactEmail")}
        value={contactEmail}
        required
        className="min-h-11"
        onChange={(e) => setContactEmail(e.target.value)}
        {...err("contactEmail")}
      />
      {recruiter && (
        <Select
          label={t("m67.recruiter.form.status")}
          options={statusOptions}
          value={status}
          className="min-h-11"
          onChange={(e) => setStatus(e.target.value as RecruiterStatus)}
        />
      )}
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
          {pending ? t("m67.action.saving") : t("m67.recruiter.form.save")}
        </Button>
      </div>
    </form>
  );
}

/** Online-only add / edit recruiter dialog (`m67.placement.manage`). */
export function RecruiterDialog({
  recruiter,
  onNotice,
}: {
  readonly recruiter?: Recruiter;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const online = useOnline();
  const canManage = useM67Permission("m67.placement.manage");
  const [open, setOpen] = useState(false);

  if (!canManage) return null;

  return (
    <Modal
      open={open}
      onOpenChange={setOpen}
      trigger={
        <Button
          type="button"
          variant={recruiter ? "secondary" : "primary"}
          size={recruiter ? "sm" : "md"}
          className="min-h-11"
          disabled={!online}
        >
          {t(recruiter ? "m67.action.edit" : "m67.recruiter.add")}
        </Button>
      }
      title={t(recruiter ? "m67.recruiter.editTitle" : "m67.recruiter.addTitle")}
    >
      {open && (
        <RecruiterForm
          {...(recruiter ? { recruiter } : {})}
          onClose={() => setOpen(false)}
          onSuccess={onNotice}
        />
      )}
    </Modal>
  );
}

/** Per-recruiter Edit and Block controls (`m67.placement.manage`, no delete). */
export function RecruiterActions({
  recruiter,
  onNotice,
}: {
  readonly recruiter: Recruiter;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const online = useOnline();
  const canManage = useM67Permission("m67.placement.manage");
  const updateRecruiter = useUpdateRecruiter();
  const [confirmBlock, setConfirmBlock] = useState(false);
  const [error, setError] = useState<MessageKey | null>(null);

  if (!canManage) return null;

  async function handleBlock() {
    if (!online) return setError("m67.action.offline");
    setError(null);
    try {
      await updateRecruiter.mutateAsync({
        recruiterId: recruiter.id,
        input: { status: "blocked" },
      });
      setConfirmBlock(false);
      onNotice("m67.recruiter.blockedNotice");
    } catch (err) {
      setError(m67ErrorKey(err));
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <RecruiterDialog recruiter={recruiter} onNotice={onNotice} />
      {recruiter.status === "active" && (
        <Modal
          open={confirmBlock}
          onOpenChange={(next) => (setConfirmBlock(next), setError(null))}
          trigger={
            <Button
              type="button"
              variant="danger"
              size="sm"
              className="min-h-11"
              disabled={!online}
            >
              {t("m67.recruiter.block")}
            </Button>
          }
          title={t("m67.recruiter.blockTitle")}
          description={t("m67.recruiter.blockDescription")}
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
                disabled={updateRecruiter.isPending}
                onClick={() => setConfirmBlock(false)}
              >
                {t("common.cancel")}
              </Button>
              <Button
                type="button"
                variant="danger"
                className="min-h-11"
                disabled={!online || updateRecruiter.isPending}
                onClick={() => void handleBlock()}
              >
                {updateRecruiter.isPending ? t("m67.action.saving") : t("m67.recruiter.block")}
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
