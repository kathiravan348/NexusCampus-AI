import type { Trip, TripVersion } from "@nexus/contracts";
import { formatMoney, isPseudoLocale, SOURCE_LOCALE, useText, type MessageKey } from "@nexus/i18n";
import { useAddTripVersion } from "@nexus/services";
import { Button, Input, Modal } from "@nexus/ui-core";
import { useState, type FormEvent } from "react";
import { useOnline } from "../../app/RouteGuard";
import { useRuntime } from "../../app/TenantRuntime";
import {
  initialVersion,
  m66ErrorKey,
  serverFieldPaths,
  useM66Permission,
  validateVersion,
  type VerField,
  type VersionDraft,
} from "./actionError";
import { RiskFooter as Footer } from "./RiskDialogs";

export function VersionFields({
  value: v,
  onChange,
  errors: err,
  requireSummary,
}: {
  readonly value: VersionDraft;
  readonly onChange: (next: VersionDraft) => void;
  readonly errors: Partial<Record<VerField, MessageKey>>;
  readonly requireSummary: boolean;
}) {
  const t = useText();
  const { locale } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const costNum = Number(v.costMinor);
  const cur = v.currency.trim().toUpperCase();
  const preview =
    Number.isInteger(costNum) && costNum >= 0 && /^[A-Z]{3}$/.test(cur)
      ? costNum === 0
        ? t("m66.version.free")
        : formatMoney(costNum, cur, safeLocale)
      : null;
  const set = (k: keyof VersionDraft) => (e: { target: { value: string } }) =>
    onChange({ ...v, [k]: k === "currency" ? e.target.value.toUpperCase() : e.target.value });
  const ep = (k?: MessageKey) => (k ? { error: t(k) } : {});

  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <Input
          type="datetime-local"
          label={t("m66.version.form.departsAt")}
          value={v.departsAt}
          required
          className="min-h-11"
          onChange={set("departsAt")}
          {...ep(err.departsAt)}
        />
        <Input
          type="datetime-local"
          label={t("m66.version.form.returnsAt")}
          value={v.returnsAt}
          required
          className="min-h-11"
          onChange={set("returnsAt")}
          {...ep(err.returnsAt)}
        />
      </div>
      <Input
        label={t("m66.version.form.destination")}
        value={v.destination}
        required
        className="min-h-11"
        onChange={set("destination")}
        {...ep(err.destination)}
      />
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1">
          <Input
            type="number"
            min={0}
            step={1}
            label={t("m66.version.form.costMinor")}
            value={v.costMinor}
            required
            className="min-h-11"
            onChange={set("costMinor")}
            {...ep(err.costPerLearner)}
          />
          {preview && (
            <p className="text-body-sm text-text-secondary">
              {t("m66.version.form.costPreview", { amount: preview })}
            </p>
          )}
        </div>
        <Input
          label={t("m66.version.form.currency")}
          value={v.currency}
          required
          className="min-h-11"
          onChange={set("currency")}
          {...ep(err.currency)}
        />
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <Input
          type="datetime-local"
          label={t("m66.version.form.stopTime")}
          value={v.stopAt}
          required
          className="min-h-11"
          onChange={set("stopAt")}
        />
        <Input
          label={t("m66.version.form.stopPlace")}
          value={v.stopPlace}
          required
          className="min-h-11"
          onChange={set("stopPlace")}
        />
        <Input
          label={t("m66.version.form.stopActivity")}
          value={v.stopActivity}
          required
          className="min-h-11"
          onChange={set("stopActivity")}
        />
      </div>
      {err.itinerary && (
        <p role="alert" className="text-body-sm text-danger-text">
          {t(err.itinerary)}
        </p>
      )}
      {requireSummary && (
        <Input
          label={t("m66.version.form.changeSummary")}
          value={v.changeSummary}
          required
          className="min-h-11"
          onChange={set("changeSummary")}
          {...ep(err.changeSummary)}
        />
      )}
    </div>
  );
}

/** Online-only New trip version dialog (`m66.trips.manage`, requires changeSummary). */
export function NewVersionDialog(props: {
  readonly trip: Trip;
  readonly currentVersion?: TripVersion;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const { trip, currentVersion, onNotice } = props;
  const t = useText();
  const online = useOnline();
  const canManage = useM66Permission("m66.trips.manage");
  const addVersion = useAddTripVersion();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<VersionDraft>(() => initialVersion(currentVersion));
  const [errors, setErrors] = useState<Partial<Record<VerField, MessageKey>>>({});
  const [submitErr, setSubmitErr] = useState<MessageKey | null>(null);
  if (
    !canManage ||
    trip.status === "running" ||
    trip.status === "completed" ||
    trip.status === "cancelled"
  )
    return null;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!online) return setSubmitErr("m66.action.offline");
    const check = validateVersion(draft, true);
    if (!check.ok)
      return (
        setErrors(check.errors),
        setSubmitErr(Object.keys(check.errors).length === 0 ? "m66.action.invalid" : null)
      );
    setErrors({});
    setSubmitErr(null);
    try {
      await addVersion.mutateAsync({ tripId: trip.id, input: check.data });
      setOpen(false);
      onNotice("m66.version.added");
    } catch (err) {
      if (serverFieldPaths(err).has("changeSummary"))
        setErrors({ changeSummary: "m66.version.form.changeSummaryRequired" });
      else setSubmitErr(m66ErrorKey(err));
    }
  }

  return (
    <Modal
      open={open}
      onOpenChange={(next) => (
        next && (setDraft(initialVersion(currentVersion)), setErrors({}), setSubmitErr(null)),
        setOpen(next)
      )}
      trigger={
        <Button type="button" variant="secondary" size="sm" className="min-h-11" disabled={!online}>
          {t("m66.version.add")}
        </Button>
      }
      title={t("m66.version.addTitle")}
    >
      {open && (
        <form noValidate onSubmit={(e) => void handleSubmit(e)} className="space-y-3">
          <VersionFields value={draft} onChange={setDraft} errors={errors} requireSummary />
          {submitErr && (
            <p role="alert" className="text-body-sm text-danger-text">
              {t(submitErr)}
            </p>
          )}
          <Footer
            online={online}
            pending={addVersion.isPending}
            submitKey="m66.version.form.save"
            onClose={() => setOpen(false)}
          />
        </form>
      )}
    </Modal>
  );
}
