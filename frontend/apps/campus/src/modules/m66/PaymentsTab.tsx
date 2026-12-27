import type { TripPayment, TripPaymentMethod } from "@nexus/contracts";
import {
  formatDateTime,
  formatMoney,
  isPseudoLocale,
  SOURCE_LOCALE,
  useText,
  type MessageKey,
} from "@nexus/i18n";
import { useTripPayments, useTripRefunds, useTrips } from "@nexus/services";
import { Badge, EmptyState, Select } from "@nexus/ui-core";
import { useMemo, useState } from "react";
import { Pager, pageOf, usePageState } from "../../app/Pager";
import { useOnline } from "../../app/RouteGuard";
import { useRuntime } from "../../app/TenantRuntime";
import { camel } from "../m38/SupportPlanList";
import { TimeQueryState } from "../m49/StaffPicker";
import { usePatientName } from "../m61/usePatientName";
import { useM66Permission } from "./actionError";
import { PayTripDialog, WaivePaymentDialog } from "./PaymentDialogs";
import { RefundTripDialog } from "./RefundTripDialog";
import { card } from "./TripsTab";

const METHOD_TONE: Readonly<Record<TripPaymentMethod, "info" | "brand" | "neutral">> = {
  wallet: "info",
  online: "brand",
  waived: "neutral",
};

/**
 * Trip payments (M66, `m66.trips.read`).
 * Renders rows strictly as the server scopes them; never renders `walletEntryId`,
 * `providerReference` or `waivedByStaffProfileId` (V-2, V-7).
 */
export function PaymentsTab() {
  const t = useText();
  const online = useOnline();
  const canConsent = useM66Permission("m66.consent.give");
  const canManage = useM66Permission("m66.trips.manage");
  const [tripId, setTripId] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const onNotice = (key: MessageKey) => setNotice(t(key));

  const trips = useTrips();
  const paymentsFilter = tripId === "" ? {} : { tripId };
  const paging = usePageState(JSON.stringify(paymentsFilter));
  const payments = useTripPayments({ ...paymentsFilter, ...pageOf(paging) });
  const refunds = useTripRefunds(tripId === "" ? {} : { tripId });
  const refundedPaymentIds = useMemo(
    () => new Set((refunds.data?.items ?? []).map((row) => row.tripPaymentId)),
    [refunds.data],
  );
  const selectedTrip = trips.data?.items.find((trip) => trip.id === tripId);

  const tripTitles = useMemo(
    () => new Map((trips.data?.items ?? []).map((trip) => [trip.id, trip.title])),
    [trips.data],
  );

  const tripOptions = [
    { value: "", label: t("m66.filter.allTrips") },
    ...(trips.data?.items ?? []).map((trip) => ({ value: trip.id, label: trip.title })),
  ];

  const sorted = payments.data
    ? [...payments.data.items].sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
    : null;

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-section-title font-semibold">{t("m66.tab.payments")}</h2>
        <div className="flex flex-wrap items-center gap-2">
          <PayTripDialog trips={trips.data?.items ?? []} onNotice={onNotice} />
          <WaivePaymentDialog trips={trips.data?.items ?? []} onNotice={onNotice} />
          {selectedTrip && payments.data && refunds.data && (
            <RefundTripDialog
              key={selectedTrip.id}
              trip={selectedTrip}
              payments={payments.data.items}
              refundedPaymentIds={refundedPaymentIds}
              onRefunded={(count) => setNotice(t("m66.refund.saved", { count }))}
            />
          )}
          {(canConsent || canManage) && !online && (
            <p className="text-body-sm text-text-secondary">{t("m66.action.offline")}</p>
          )}
        </div>
      </div>
      {notice && (
        <p role="status" aria-live="polite" className="text-body-sm text-success-text">
          {notice}
        </p>
      )}
      <div className="max-w-xs">
        <Select
          label={t("m66.filter.trip")}
          options={tripOptions}
          value={tripId}
          onChange={(event) => setTripId(event.target.value)}
        />
      </div>
      {!sorted ? (
        <TimeQueryState query={payments} />
      ) : sorted.length === 0 ? (
        <EmptyState title={t("common.empty")} />
      ) : (
        <ul aria-label={t("m66.tab.payments")} className="space-y-3">
          {sorted.map((payment) => (
            <PaymentRow
              key={payment.id}
              payment={payment}
              refunded={refundedPaymentIds.has(payment.id)}
              tripTitle={tripTitles.get(payment.tripId) ?? t("m66.trip.unknown")}
            />
          ))}
        </ul>
      )}
      <Pager state={paging} data={payments.data} loading={payments.isPlaceholderData} />
    </section>
  );
}

function PaymentRow({
  payment,
  refunded,
  tripTitle,
}: {
  readonly payment: TripPayment;
  readonly refunded: boolean;
  readonly tripTitle: string;
}) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const learnerName = usePatientName("learner", payment.learnerId);

  return (
    <li className={card}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-semibold text-text-primary">{tripTitle}</span>
          <Badge tone={METHOD_TONE[payment.method]}>
            {t(`m66.payment.method.${camel(payment.method)}`)}
          </Badge>
          {refunded && <Badge tone="success">{t("m66.refund.badge")}</Badge>}
        </div>
        <span className="font-semibold text-text-primary">
          {formatMoney(payment.amount, payment.currency, safeLocale)}
        </span>
      </div>
      <div className="flex flex-wrap gap-x-3 gap-y-1 text-body-sm text-text-secondary">
        <span>{learnerName}</span>
        <span>{formatDateTime(payment.at, { locale: safeLocale, timeZone })}</span>
      </div>
    </li>
  );
}
