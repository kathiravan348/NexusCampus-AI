import { TripPaymentInputSchema, type Trip } from "@nexus/contracts";
import { formatMoney, isPseudoLocale, SOURCE_LOCALE, useText, type MessageKey } from "@nexus/i18n";
import { useMe, usePayTrip, useTripVersions } from "@nexus/services";
import { Input, Select } from "@nexus/ui-core";
import { useMemo, useState, type FormEvent } from "react";
import { useOnline } from "../../app/RouteGuard";
import { useRuntime } from "../../app/TenantRuntime";
import { camel } from "../m38/SupportPlanList";
import { m66ErrorKey, useM66Permission } from "./actionError";
import { ActionModal, isFamilyTrip, LearnerSelectField } from "./ConsentPaymentDialogs";
import { RiskFooter as Footer } from "./RiskDialogs";

function PayTripForm(props: {
  readonly trips: readonly Trip[];
  readonly mode: "guardian" | "waive";
  readonly onClose: () => void;
  readonly onSuccess: (key: MessageKey) => void;
}) {
  const { trips, mode, onClose, onSuccess } = props;
  const t = useText();
  const online = useOnline();
  const { locale } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const payTrip = usePayTrip();
  const [tripId, setTripId] = useState("");
  const [learnerId, setLearnerId] = useState("");
  const [method, setMethod] = useState<"wallet" | "online">("wallet");
  const [providerRef, setProviderRef] = useState("");
  const [refErr, setRefErr] = useState<MessageKey | null>(null);
  const [error, setError] = useState<MessageKey | null>(null);

  const effTrip = trips.find((x) => x.id === tripId) ?? trips[0]!;
  const versions = useTripVersions({ tripId: effTrip.id });
  const currentVersion = (versions.data?.items ?? []).find(
    (v) => v.version === effTrip.currentVersion,
  );
  const effLearnerId = effTrip.learnerIds.includes(learnerId)
    ? learnerId
    : (effTrip.learnerIds[0] ?? "");
  const amountLabel = currentVersion
    ? currentVersion.costPerLearner === 0
      ? t("m66.version.free")
      : formatMoney(currentVersion.costPerLearner, currentVersion.currency, safeLocale)
    : null;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!online) return setError("m66.action.offline");
    if (!effLearnerId) return setError("m66.action.invalid");
    if (mode === "guardian" && method === "online" && !providerRef.trim())
      return setRefErr("m66.payment.form.referenceRequired");
    const parsed = TripPaymentInputSchema.safeParse({
      tripId: effTrip.id,
      learnerId: effLearnerId,
      method: mode === "waive" ? "waived" : method,
      providerReference: mode === "guardian" && method === "online" ? providerRef.trim() : null,
    });
    if (!parsed.success) return setError("m66.action.invalid");
    setRefErr(null);
    setError(null);
    try {
      await payTrip.mutateAsync(parsed.data);
      onClose();
      onSuccess(mode === "waive" ? "m66.payment.waived" : "m66.payment.recorded");
    } catch (err) {
      setError(m66ErrorKey(err, { conflictKey: "m66.payment.conflict" }));
    }
  }

  return (
    <form noValidate onSubmit={(e) => void handleSubmit(e)} className="space-y-3">
      <Select
        label={t("m66.consent.form.trip")}
        options={trips.map((tr) => ({ value: tr.id, label: tr.title }))}
        value={effTrip.id}
        required
        className="min-h-11"
        onChange={(e) => (setTripId(e.target.value), setLearnerId(""))}
      />
      <LearnerSelectField
        learnerIds={effTrip.learnerIds}
        value={effLearnerId}
        onChange={setLearnerId}
      />
      {amountLabel && (
        <p className="text-body-sm font-medium text-text-primary">
          {t("m66.payment.form.amount", { amount: amountLabel })}
        </p>
      )}
      {mode === "guardian" && (
        <>
          <Select
            label={t("m66.payment.form.method")}
            options={(["wallet", "online"] as const).map((m) => ({
              value: m,
              label: t(`m66.payment.method.${camel(m)}`),
            }))}
            value={method}
            className="min-h-11"
            onChange={(e) => setMethod(e.target.value as "wallet" | "online")}
          />
          {method === "online" && (
            <Input
              label={t("m66.payment.form.providerReference")}
              value={providerRef}
              required
              className="min-h-11"
              onChange={(e) => setProviderRef(e.target.value)}
              {...(refErr ? { error: t(refErr) } : {})}
            />
          )}
        </>
      )}
      {error && (
        <p role="alert" className="text-body-sm text-danger-text">
          {t(error)}
        </p>
      )}
      <Footer
        online={online}
        pending={payTrip.isPending}
        submitKey={mode === "waive" ? "m66.payment.form.waiveSubmit" : "m66.payment.form.submit"}
        onClose={onClose}
      />
    </form>
  );
}

/** Online-only guardian payment dialog (`m66.consent.give`, own learners on open/confirmed trips). */
export function PayTripDialog({
  trips,
  onNotice,
}: {
  readonly trips: readonly Trip[];
  readonly onNotice: (key: MessageKey) => void;
}) {
  const me = useMe();
  const canConsent =
    useM66Permission("m66.consent.give") &&
    me.data?.roleProfiles.some((p) => p.kind === "guardian" && p.status === "active");
  const eligible = useMemo(() => trips.filter(isFamilyTrip), [trips]);
  if (!canConsent || eligible.length === 0) return null;
  return (
    <ActionModal labelKey="m66.payment.pay" titleKey="m66.payment.payTitle">
      {(close) => (
        <PayTripForm trips={eligible} mode="guardian" onClose={close} onSuccess={onNotice} />
      )}
    </ActionModal>
  );
}

/** Online-only manager payment waiver dialog (`m66.trips.manage`). */
export function WaivePaymentDialog({
  trips,
  onNotice,
}: {
  readonly trips: readonly Trip[];
  readonly onNotice: (key: MessageKey) => void;
}) {
  const canManage = useM66Permission("m66.trips.manage");
  const eligible = useMemo(
    () =>
      trips.filter(
        (tr) => tr.status !== "cancelled" && tr.status !== "completed" && tr.learnerIds.length > 0,
      ),
    [trips],
  );
  if (!canManage || eligible.length === 0) return null;
  return (
    <ActionModal labelKey="m66.payment.waive" titleKey="m66.payment.waiveTitle" variant="secondary">
      {(close) => (
        <PayTripForm trips={eligible} mode="waive" onClose={close} onSuccess={onNotice} />
      )}
    </ActionModal>
  );
}
