import {
  ExchangeAgreementInputSchema,
  ExchangeAgreementPatchSchema,
  ExchangeCreditSystemSchema,
  ExchangeDirectionSchema,
  type ExchangeAgreement,
  type ExchangeCreditSystem,
  type ExchangeDirection,
} from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useAddExchangeAgreement, useUpdateExchangeAgreement } from "@nexus/services";
import { Button, Input, Modal, Select } from "@nexus/ui-core";
import { useState, type FormEvent } from "react";
import { useOnline } from "../../app/RouteGuard";
import { useRuntime } from "../../app/TenantRuntime";
import { camel } from "../m38/SupportPlanList";
import {
  countryOptions,
  m69ErrorKey,
  useM69Permission,
  validateAgreementFields,
  type AgreementField,
} from "./actionError";
import { DialogFooter } from "./DialogFooter";

/** Online-only add / edit exchange agreement dialog (`m69.international.manage`). */
export function AgreementDialog({
  agreement,
  onNotice,
}: {
  readonly agreement?: ExchangeAgreement;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const online = useOnline();
  const canManage = useM69Permission("m69.international.manage");
  const [open, setOpen] = useState(false);
  if (!canManage) return null;
  const isEdit = agreement !== undefined;

  return (
    <Modal
      open={open}
      onOpenChange={setOpen}
      trigger={
        <Button
          type="button"
          variant={isEdit ? "secondary" : "primary"}
          size="sm"
          className="min-h-11"
          disabled={!online}
        >
          {t(isEdit ? "m69.action.edit" : "m69.exchange.add")}
        </Button>
      }
      title={t(isEdit ? "m69.exchange.editTitle" : "m69.exchange.addTitle")}
    >
      {open && (
        <AgreementForm
          agreement={agreement}
          onClose={() => setOpen(false)}
          onSaved={() => (
            setOpen(false),
            onNotice(isEdit ? "m69.exchange.updated" : "m69.exchange.saved")
          )}
        />
      )}
    </Modal>
  );
}

function AgreementForm({
  agreement,
  onClose,
  onSaved,
}: {
  readonly agreement?: ExchangeAgreement;
  readonly onClose: () => void;
  readonly onSaved: () => void;
}) {
  const t = useText();
  const online = useOnline();
  const { locale } = useRuntime();
  const isEdit = agreement !== undefined;
  const add = useAddExchangeAgreement();
  const update = useUpdateExchangeAgreement();
  const [d, setD] = useState({
    partnerName: agreement?.partnerName ?? "",
    partnerCountry: agreement?.partnerCountry ?? "DE",
    direction: (agreement?.direction ?? "both") as ExchangeDirection,
    startsOn: agreement?.startsOn ?? "2027-01-01",
    endsOn: agreement?.endsOn ?? "2028-12-31",
    seatsPerYear: String(agreement?.seatsPerYear ?? 4),
    creditSystem: (agreement?.creditSystem ?? "ects") as ExchangeCreditSystem,
  });
  const [fields, setFields] = useState<Partial<Record<AgreementField, MessageKey>>>({});
  const [error, setError] = useState<MessageKey | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!online) return setError("m69.action.offline");
    const { seats, errors } = validateAgreementFields({
      isEdit,
      partnerName: d.partnerName,
      startsOn: d.startsOn,
      compareStart: isEdit ? agreement.startsOn : d.startsOn,
      endsOn: d.endsOn,
      seatsPerYear: d.seatsPerYear,
    });
    if (Object.keys(errors).length > 0) return (setFields(errors), setError(null));
    setFields({});
    setError(null);
    try {
      if (isEdit) {
        const parsed = ExchangeAgreementPatchSchema.safeParse({
          seatsPerYear: seats,
          endsOn: d.endsOn,
        });
        if (!parsed.success) return setError("m69.action.invalid");
        await update.mutateAsync({ agreementId: agreement.id, input: parsed.data });
      } else {
        const parsed = ExchangeAgreementInputSchema.safeParse({
          ...d,
          partnerName: d.partnerName.trim(),
          seatsPerYear: seats,
        });
        if (!parsed.success) return setError("m69.action.invalid");
        await add.mutateAsync(parsed.data);
      }
      onSaved();
    } catch (err) {
      setError(m69ErrorKey(err));
    }
  }

  return (
    <form noValidate onSubmit={(e) => void submit(e)} className="space-y-3">
      {!isEdit && (
        <>
          <Input
            label={t("m69.exchange.form.partnerName")}
            value={d.partnerName}
            error={fields.partnerName ? t(fields.partnerName) : undefined}
            onChange={(e) => setD({ ...d, partnerName: e.target.value })}
          />
          <Select
            label={t("m69.exchange.form.partnerCountry")}
            options={countryOptions(locale)}
            value={d.partnerCountry}
            onChange={(e) => setD({ ...d, partnerCountry: e.target.value })}
          />
          <Select
            label={t("m69.exchange.form.direction")}
            options={ExchangeDirectionSchema.options.map((v) => ({
              value: v,
              label: t(`m69.exchange.direction.${camel(v)}`),
            }))}
            value={d.direction}
            onChange={(e) => setD({ ...d, direction: e.target.value as ExchangeDirection })}
          />
          <Input
            type="date"
            label={t("m69.exchange.form.startsOn")}
            value={d.startsOn}
            error={fields.startsOn ? t(fields.startsOn) : undefined}
            onChange={(e) => setD({ ...d, startsOn: e.target.value })}
          />
          <Select
            label={t("m69.exchange.form.creditSystem")}
            options={ExchangeCreditSystemSchema.options.map((v) => ({
              value: v,
              label: t(`m69.exchange.creditSystem.${camel(v)}`),
            }))}
            value={d.creditSystem}
            onChange={(e) => setD({ ...d, creditSystem: e.target.value as ExchangeCreditSystem })}
          />
        </>
      )}
      <Input
        type="date"
        label={t("m69.exchange.form.endsOn")}
        value={d.endsOn}
        error={fields.endsOn ? t(fields.endsOn) : undefined}
        onChange={(e) => setD({ ...d, endsOn: e.target.value })}
      />
      <Input
        type="number"
        min={1}
        max={500}
        label={t("m69.exchange.form.seatsPerYear")}
        value={d.seatsPerYear}
        error={fields.seatsPerYear ? t(fields.seatsPerYear) : undefined}
        onChange={(e) => setD({ ...d, seatsPerYear: e.target.value })}
      />
      {error && (
        <p role="alert" className="text-body-sm text-danger-text">
          {t(error)}
        </p>
      )}
      <DialogFooter
        online={online}
        pending={add.isPending || update.isPending}
        submitKey="m69.exchange.save"
        onClose={onClose}
      />
    </form>
  );
}

/** Online-only next step (`draft` → `active` → `expired`) and edit controls on an agreement. */
export function AgreementActions({
  agreement,
  onNotice,
}: {
  readonly agreement: ExchangeAgreement;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const online = useOnline();
  const canManage = useM69Permission("m69.international.manage");
  const update = useUpdateExchangeAgreement();
  const [error, setError] = useState<MessageKey | null>(null);
  if (!canManage) return null;
  const next =
    agreement.status === "draft" ? "active" : agreement.status === "active" ? "expired" : null;

  async function advance(status: "active" | "expired") {
    if (!online) return setError("m69.action.offline");
    setError(null);
    try {
      await update.mutateAsync({ agreementId: agreement.id, input: { status } });
      onNotice("m69.exchange.updated");
    } catch (err) {
      setError(m69ErrorKey(err));
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <AgreementDialog agreement={agreement} onNotice={onNotice} />
      {next && (
        <Button
          type="button"
          variant={next === "active" ? "primary" : "secondary"}
          size="sm"
          className="min-h-11"
          disabled={!online || update.isPending}
          onClick={() => void advance(next)}
        >
          {t(next === "active" ? "m69.exchange.activate" : "m69.exchange.markExpired")}
        </Button>
      )}
      {error && (
        <p role="alert" className="text-body-sm text-danger-text">
          {t(error)}
        </p>
      )}
    </div>
  );
}
