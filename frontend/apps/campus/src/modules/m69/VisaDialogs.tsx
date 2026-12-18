import {
  VisaKindSchema,
  VisaRecordInputSchema,
  VisaRecordPatchSchema,
  VisaStatusSchema,
  type VisaKind,
  type VisaRecord,
  type VisaStatus,
} from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useAddVisaRecord, useUpdateVisaRecord } from "@nexus/services";
import { Button, Input, Modal, Select } from "@nexus/ui-core";
import { useState, type FormEvent } from "react";
import { useOnline } from "../../app/RouteGuard";
import { useRuntime } from "../../app/TenantRuntime";
import { camel } from "../m38/SupportPlanList";
import {
  countryOptions,
  m69ErrorKey,
  serverFieldPaths,
  useM69Permission,
  validateVisaFields,
  type VisaField,
} from "./actionError";
import { DialogFooter } from "./ProfileDialogs";

/** Online-only Add visa record dialog (`m69.international.manage`, last 4 digits only). */
export function AddVisaDialog({
  learnerId,
  onNotice,
}: {
  readonly learnerId: string;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const online = useOnline();
  const canManage = useM69Permission("m69.international.manage");
  const [open, setOpen] = useState(false);
  if (!canManage) return null;

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Modal
        open={open}
        onOpenChange={setOpen}
        trigger={
          <Button type="button" variant="primary" size="sm" className="min-h-11" disabled={!online}>
            {t("m69.visa.add")}
          </Button>
        }
        title={t("m69.visa.addTitle")}
      >
        {open && (
          <AddVisaForm
            learnerId={learnerId}
            onClose={() => setOpen(false)}
            onSaved={() => (setOpen(false), onNotice("m69.visa.saved"))}
          />
        )}
      </Modal>
      {!online && <p className="text-body-sm text-text-secondary">{t("m69.action.offline")}</p>}
    </div>
  );
}

function AddVisaForm({
  learnerId,
  onClose,
  onSaved,
}: {
  readonly learnerId: string;
  readonly onClose: () => void;
  readonly onSaved: () => void;
}) {
  const t = useText();
  const online = useOnline();
  const { locale } = useRuntime();
  const addVisa = useAddVisaRecord();
  const [country, setCountry] = useState("GB");
  const [kind, setKind] = useState<VisaKind>("student");
  const [status, setStatus] = useState<VisaStatus>("planned");
  const [referenceLast4, setReferenceLast4] = useState("");
  const [issuedOn, setIssuedOn] = useState("");
  const [expiresOn, setExpiresOn] = useState("");
  const [conditions, setConditions] = useState("");
  const [fields, setFields] = useState<Partial<Record<VisaField, MessageKey>>>({});
  const [error, setError] = useState<MessageKey | null>(null);
  const needsDates = status === "granted" || status === "expired";

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!online) return setError("m69.action.offline");
    const nextErrors = validateVisaFields({
      referenceLast4,
      needsDates,
      issuedOn,
      expiresOn,
      conditions,
    });
    if (Object.keys(nextErrors).length > 0) return (setFields(nextErrors), setError(null));
    const parsed = VisaRecordInputSchema.safeParse({
      learnerId,
      country,
      kind,
      status,
      referenceLast4: referenceLast4.trim() || null,
      issuedOn: needsDates ? issuedOn.trim() : null,
      expiresOn: needsDates ? expiresOn.trim() : null,
      conditions: conditions.trim() || null,
    });
    if (!parsed.success) return setError("m69.action.invalid");
    setFields({});
    setError(null);
    try {
      await addVisa.mutateAsync(parsed.data);
      onSaved();
    } catch (err) {
      const paths = serverFieldPaths(err);
      const serverErrs: Partial<Record<VisaField, MessageKey>> = {};
      if (paths.has("referenceLast4"))
        serverErrs.referenceLast4 = "m69.visa.form.referenceLast4Invalid";
      if (paths.has("issuedOn")) serverErrs.issuedOn = "m69.visa.form.datesRequired";
      if (paths.has("expiresOn")) serverErrs.expiresOn = "m69.visa.form.expiresAfterIssued";
      setFields(serverErrs);
      setError(m69ErrorKey(err));
    }
  }

  return (
    <form noValidate onSubmit={(e) => void submit(e)} className="space-y-3">
      <Select
        label={t("m69.visa.form.country")}
        options={countryOptions(locale)}
        value={country}
        onChange={(e) => setCountry(e.target.value)}
      />
      <Select
        label={t("m69.visa.form.kind")}
        options={VisaKindSchema.options.map((v) => ({
          value: v,
          label: t(`m69.visa.kind.${camel(v)}`),
        }))}
        value={kind}
        onChange={(e) => setKind(e.target.value as VisaKind)}
      />
      <Select
        label={t("m69.visa.form.status")}
        options={VisaStatusSchema.options.map((v) => ({
          value: v,
          label: t(`m69.visa.status.${camel(v)}`),
        }))}
        value={status}
        onChange={(e) => setStatus(e.target.value as VisaStatus)}
      />
      <Input
        label={t("m69.visa.form.referenceLast4")}
        inputMode="numeric"
        value={referenceLast4}
        error={fields.referenceLast4 ? t(fields.referenceLast4) : undefined}
        onChange={(e) => setReferenceLast4(e.target.value)}
      />
      {needsDates && (
        <>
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
        </>
      )}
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
        pending={addVisa.isPending}
        onClose={onClose}
      />
    </form>
  );
}

/** Online-only next allowed status controls on a visa record (`m69.international.manage`). */
export function VisaStatusActions({
  visa,
  onNotice,
}: {
  readonly visa: VisaRecord;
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
  if (!canManage || visa.status === "refused" || visa.status === "expired") return null;

  async function moveTo(status: "applied" | "refused" | "expired") {
    if (!online) return setError("m69.action.offline");
    const parsed = VisaRecordPatchSchema.safeParse({ status });
    if (!parsed.success) return setError("m69.action.invalid");
    setError(null);
    try {
      await updateVisa.mutateAsync({ visaId: visa.id, input: parsed.data });
      onNotice("m69.visa.updated");
    } catch (err) {
      setError(m69ErrorKey(err));
    }
  }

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
    <div className="space-y-1 pt-1">
      <div className="flex flex-wrap items-center gap-2">
        {visa.status === "planned" && (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            className="min-h-11"
            disabled={!online || updateVisa.isPending}
            onClick={() => void moveTo("applied")}
          >
            {t("m69.visa.markApplied")}
          </Button>
        )}
        {visa.status === "applied" && (
          <>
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
                  disabled={!online || updateVisa.isPending}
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
            <Button
              type="button"
              variant="danger"
              size="sm"
              className="min-h-11"
              disabled={!online || updateVisa.isPending}
              onClick={() => void moveTo("refused")}
            >
              {t("m69.visa.markRefused")}
            </Button>
          </>
        )}
        {visa.status === "granted" && (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            className="min-h-11"
            disabled={!online || updateVisa.isPending}
            onClick={() => void moveTo("expired")}
          >
            {t("m69.visa.markExpired")}
          </Button>
        )}
      </div>
      {!online && <p className="text-body-sm text-text-secondary">{t("m69.action.offline")}</p>}
      {!grantOpen && error && (
        <p role="alert" className="text-body-sm text-danger-text">
          {t(error)}
        </p>
      )}
    </div>
  );
}
