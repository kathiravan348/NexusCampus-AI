import {
  PlacementOfferInputSchema,
  type PlacementApplication,
  type PlacementDrive,
  type PlacementOffer,
} from "@nexus/contracts";
import { formatMoney, isPseudoLocale, SOURCE_LOCALE, useText, type MessageKey } from "@nexus/i18n";
import {
  ApiRequestError,
  useLocaleSettings,
  useMakeOffer,
  useRevokeOffer,
  useUploadPlacementFile,
} from "@nexus/services";
import { Button, Input, Modal } from "@nexus/ui-core";
import { useState, type FormEvent } from "react";
import { useOnline } from "../../app/RouteGuard";
import { useRuntime } from "../../app/TenantRuntime";
import { ActionFooter } from "./ActionFooter";
import { m67ErrorKey, serverFieldPaths, useM67Permission } from "./actionError";
import { OfferLetterField, placementUploadErrorKey } from "./OfferLetterField";

type FieldName = "role" | "ctcAnnual" | "currency" | "joiningOn" | "offerLetterFileId";
type FieldErrors = Partial<Record<FieldName, MessageKey>>;

function MakeOfferForm({
  application,
  drive,
  onClose,
  onSuccess,
}: {
  readonly application: PlacementApplication;
  readonly drive: PlacementDrive | undefined;
  readonly onClose: () => void;
  readonly onSuccess: (key: MessageKey) => void;
}) {
  const t = useText();
  const online = useOnline();
  const { locale } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const settings = useLocaleSettings();
  const upload = useUploadPlacementFile();
  const makeOffer = useMakeOffer();

  const [role, setRole] = useState(drive?.roles[0] ?? "");
  const [ctcText, setCtcText] = useState(drive?.ctcMin != null ? String(drive.ctcMin) : "");
  const [currency, setCurrency] = useState(drive?.currency ?? settings.data?.currency ?? "GBP");
  const [joiningOn, setJoiningOn] = useState("");
  const [letterFile, setLetterFile] = useState<File | null>(null);
  const [uploadedLetterId, setUploadedLetterId] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [submitError, setSubmitError] = useState<MessageKey | null>(null);
  const busy = upload.isPending || makeOffer.isPending;

  const ctcNum = ctcText.trim() ? Number(ctcText.trim()) : Number.NaN;
  const ctcPreview =
    Number.isInteger(ctcNum) && ctcNum >= 0 && /^[A-Z]{3}$/.test(currency.trim().toUpperCase())
      ? formatMoney(ctcNum, currency.trim().toUpperCase(), safeLocale)
      : null;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!online) return setSubmitError("m67.action.offline");

    const errors: FieldErrors = {};
    const cleanCurrency = currency.trim().toUpperCase();
    if (!role.trim()) errors.role = "m67.offer.form.roleRequired";
    if (!Number.isInteger(ctcNum) || ctcNum < 0) errors.ctcAnnual = "m67.offer.form.ctcRequired";
    if (!/^[A-Z]{3}$/.test(cleanCurrency)) errors.currency = "m67.drive.form.currencyInvalid";
    if (Object.keys(errors).length > 0) return (setFieldErrors(errors), setSubmitError(null));

    setFieldErrors({});
    setSubmitError(null);

    let letterFileId = uploadedLetterId;
    if (letterFileId === null && letterFile !== null) {
      try {
        const uploaded = await upload.mutateAsync({
          file: letterFile,
          kind: "offer_letter",
          applicationId: application.id,
        });
        letterFileId = uploaded.id;
        setUploadedLetterId(uploaded.id);
      } catch (err) {
        if (err instanceof ApiRequestError && err.status === 422) {
          setFieldErrors({ offerLetterFileId: "m67.offer.form.letterInvalid" });
        } else {
          setSubmitError(placementUploadErrorKey(err));
        }
        return;
      } finally {
        upload.reset();
      }
    }

    const parsed = PlacementOfferInputSchema.safeParse({
      applicationId: application.id,
      role: role.trim(),
      ctcAnnual: ctcNum,
      currency: cleanCurrency,
      joiningOn: joiningOn.trim() ? joiningOn.trim() : null,
      offerLetterFileId: letterFileId,
    });
    if (!parsed.success) return setSubmitError("m67.action.invalid");

    try {
      await makeOffer.mutateAsync(parsed.data);
      onClose();
      onSuccess("m67.offer.madeNotice");
    } catch (err) {
      const paths = serverFieldPaths(err);
      const next: FieldErrors = {};
      if (paths.has("role")) next.role = "m67.offer.form.roleRequired";
      if (paths.has("ctcAnnual")) next.ctcAnnual = "m67.offer.form.ctcRequired";
      if (paths.has("currency")) next.currency = "m67.drive.form.currencyInvalid";
      if (paths.has("joiningOn")) next.joiningOn = "m67.offer.form.joiningInvalid";
      if (paths.has("offerLetterFileId")) {
        setUploadedLetterId(null);
        next.offerLetterFileId = "m67.offer.form.letterInvalid";
      }
      if (Object.keys(next).length > 0) return (setFieldErrors(next), setSubmitError(null));
      setSubmitError(m67ErrorKey(err));
    }
  }

  return (
    <form noValidate onSubmit={(event) => void handleSubmit(event)} className="space-y-3">
      <Input
        label={t("m67.offer.form.role")}
        value={role}
        required
        className="min-h-11"
        onChange={(e) => setRole(e.target.value)}
        {...(fieldErrors.role ? { error: t(fieldErrors.role) } : {})}
      />
      <div className="grid gap-3 sm:grid-cols-2">
        <Input
          type="number"
          min={0}
          label={t("m67.offer.form.ctcAnnual")}
          value={ctcText}
          required
          className="min-h-11"
          onChange={(e) => setCtcText(e.target.value)}
          {...(fieldErrors.ctcAnnual ? { error: t(fieldErrors.ctcAnnual) } : {})}
        />
        <Input
          label={t("m67.drive.form.currency")}
          value={currency}
          required
          className="min-h-11"
          onChange={(e) => setCurrency(e.target.value)}
          {...(fieldErrors.currency ? { error: t(fieldErrors.currency) } : {})}
        />
      </div>
      {ctcPreview && (
        <p className="text-body-sm text-text-secondary">
          {t("m67.drive.form.ctcPreview", { amount: ctcPreview })}
        </p>
      )}
      <Input
        type="date"
        label={t("m67.offer.form.joiningOn")}
        value={joiningOn}
        className="min-h-11"
        onChange={(e) => setJoiningOn(e.target.value)}
        {...(fieldErrors.joiningOn ? { error: t(fieldErrors.joiningOn) } : {})}
      />
      <OfferLetterField
        file={letterFile}
        uploadedFileId={uploadedLetterId}
        pending={upload.isPending}
        error={fieldErrors.offerLetterFileId ?? null}
        onFileSelect={(file, err) => {
          setLetterFile(file);
          setUploadedLetterId(null);
          setFieldErrors((prev) => ({
            ...prev,
            ...(err ? { offerLetterFileId: err } : { offerLetterFileId: undefined }),
          }));
        }}
      />
      {submitError && (
        <p role="alert" className="text-body-sm text-danger-text">
          {t(submitError)}
        </p>
      )}
      <ActionFooter
        online={online}
        pending={busy}
        variant="primary"
        submitType="submit"
        confirmLabel="m67.offer.form.save"
        onCancel={onClose}
      />
    </form>
  );
}

/** Online-only make offer dialog for a selected application (`m67.placement.manage`). */
export function MakeOfferDialog({
  application,
  drive,
  onNotice,
}: {
  readonly application: PlacementApplication;
  readonly drive: PlacementDrive | undefined;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const online = useOnline();
  const canManage = useM67Permission("m67.placement.manage");
  const [open, setOpen] = useState(false);

  if (!canManage || application.status !== "selected") return null;

  return (
    <Modal
      open={open}
      onOpenChange={setOpen}
      trigger={
        <Button type="button" variant="primary" size="sm" className="min-h-11" disabled={!online}>
          {t("m67.offer.make")}
        </Button>
      }
      title={t("m67.offer.makeTitle")}
    >
      {open && (
        <MakeOfferForm
          application={application}
          drive={drive}
          onClose={() => setOpen(false)}
          onSuccess={onNotice}
        />
      )}
    </Modal>
  );
}

/** Online-only revoke offer confirmation dialog (`m67.placement.manage`, offered offers only). */
export function RevokeOfferDialog({
  offer,
  onNotice,
}: {
  readonly offer: PlacementOffer;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const online = useOnline();
  const canManage = useM67Permission("m67.placement.manage");
  const revokeOffer = useRevokeOffer();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<MessageKey | null>(null);

  if (!canManage || offer.status !== "offered") return null;

  async function handleRevoke() {
    if (!online) return setError("m67.action.offline");
    setError(null);
    try {
      await revokeOffer.mutateAsync({ offerId: offer.id });
      setOpen(false);
      onNotice("m67.offer.revokedNotice");
    } catch (err) {
      setError(m67ErrorKey(err));
    }
  }

  return (
    <Modal
      open={open}
      onOpenChange={(next) => (setOpen(next), setError(null))}
      trigger={
        <Button type="button" variant="danger" size="sm" className="min-h-11" disabled={!online}>
          {t("m67.offer.revoke")}
        </Button>
      }
      title={t("m67.offer.revokeTitle")}
      description={t("m67.offer.revokeDescription")}
    >
      <div className="space-y-3">
        {error && (
          <p role="alert" className="text-body-sm text-danger-text">
            {t(error)}
          </p>
        )}
        <ActionFooter
          online={online}
          pending={revokeOffer.isPending}
          variant="danger"
          confirmLabel="m67.offer.revoke"
          onCancel={() => setOpen(false)}
          onConfirm={() => void handleRevoke()}
        />
      </div>
    </Modal>
  );
}
