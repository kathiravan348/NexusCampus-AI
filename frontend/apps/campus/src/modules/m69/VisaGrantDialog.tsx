import { VisaRecordPatchSchema, type VisaRecord } from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useUpdateVisaRecord } from "@nexus/services";
import { Button, Input, Modal } from "@nexus/ui-core";
import { useState, type FormEvent } from "react";
import { useOnline } from "../../app/RouteGuard";
import { m69ErrorKey, useM69Permission, validateVisaFields, type VisaField } from "./actionError";
import { DialogFooter } from "./DialogFooter";

/**
 * Online-only grant visa dialog (`m69.international.manage`, deny by default).
 * Accepts optional last-4 digits only and displays any stored reference masked (`•••• 1234`).
 */
export function VisaGrantDialog({
  visa,
  disabled = false,
  onNotice,
}: {
  readonly visa: VisaRecord;
  readonly disabled?: boolean;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const online = useOnline();
  const canManage = useM69Permission("m69.international.manage");
  const updateVisa = useUpdateVisaRecord();
  const [grantOpen, setGrantOpen] = useState(false);
  const [issuedOn, setIssuedOn] = useState("");
  const [expiresOn, setExpiresOn] = useState("");
  const [referenceLast4, setReferenceLast4] = useState("");
  const [conditions, setConditions] = useState(visa.conditions ?? "");
  const [fields, setFields] = useState<Partial<Record<VisaField, MessageKey>>>({});
  const [error, setError] = useState<MessageKey | null>(null);
  if (!canManage || visa.status !== "applied") return null;

  async function submitGrant(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!online) return setError("m69.action.offline");
    const nextErrors = validateVisaFields({
      referenceLast4,
      needsDates: true,
      issuedOn,
      expiresOn,
      conditions,
    });
    if (Object.keys(nextErrors).length > 0) return (setFields(nextErrors), setError(null));
    const parsed = VisaRecordPatchSchema.safeParse({
      status: "granted",
      issuedOn: issuedOn.trim(),
      expiresOn: expiresOn.trim(),
      conditions: conditions.trim() || null,
      ...(referenceLast4.trim() ? { referenceLast4: referenceLast4.trim() } : {}),
    });
    if (!parsed.success) return setError("m69.action.invalid");
    setFields({});
    setError(null);
    try {
      await updateVisa.mutateAsync({ visaId: visa.id, input: parsed.data });
      setGrantOpen(false);
      onNotice("m69.visa.updated");
    } catch (err) {
      setError(m69ErrorKey(err));
    }
  }

  return (
    <Modal
      open={grantOpen}
      onOpenChange={(next) => {
        if (next) {
          setIssuedOn("");
          setExpiresOn("");
          setReferenceLast4("");
          setConditions(visa.conditions ?? "");
          setFields({});
          setError(null);
        }
        setGrantOpen(next);
      }}
      trigger={
        <Button
          type="button"
          variant="primary"
          size="sm"
          className="min-h-11"
          disabled={!online || disabled || updateVisa.isPending}
        >
          {t("m69.visa.markGranted")}
        </Button>
      }
      title={t("m69.visa.grantTitle")}
    >
      {grantOpen && (
        <form noValidate onSubmit={(e) => void submitGrant(e)} className="space-y-3">
          {visa.referenceLast4 !== null && (
            <p className="text-body-sm text-text-secondary">
              {t("m69.visa.maskedReference", { last4: visa.referenceLast4 })}
            </p>
          )}
          <Input
            type="date"
            label={t("m69.visa.form.issuedOn")}
            value={issuedOn}
            error={fields.issuedOn ? t(fields.issuedOn) : undefined}
            onChange={(e) => setIssuedOn(e.target.value)}
          />
          <Input
            type="date"
            label={t("m69.visa.form.expiresOn")}
            value={expiresOn}
            error={fields.expiresOn ? t(fields.expiresOn) : undefined}
            onChange={(e) => setExpiresOn(e.target.value)}
          />
          <Input
            label={t("m69.visa.form.referenceLast4")}
            inputMode="numeric"
            value={referenceLast4}
            error={fields.referenceLast4 ? t(fields.referenceLast4) : undefined}
            onChange={(e) => setReferenceLast4(e.target.value)}
          />
          <Input
            label={t("m69.visa.form.conditions")}
            value={conditions}
            error={fields.conditions ? t(fields.conditions) : undefined}
            onChange={(e) => setConditions(e.target.value)}
          />
          {error && (
            <p role="alert" className="text-body-sm text-danger-text">
              {t(error)}
            </p>
          )}
          <DialogFooter
            submitKey="m69.visa.save"
            online={online}
            pending={updateVisa.isPending}
            onClose={() => setGrantOpen(false)}
          />
        </form>
      )}
    </Modal>
  );
}
