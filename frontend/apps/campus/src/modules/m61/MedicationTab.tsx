import type {
  AdministrationOutcome,
  MedicationAdministration,
  MedicationOrder,
} from "@nexus/contracts";
import { Pager, pageOf, usePageState } from "../../app/Pager";
import {
  formatDateTime,
  isPseudoLocale,
  SOURCE_LOCALE,
  useText,
  type MessageKey,
} from "@nexus/i18n";
import { useMedicationAdministrations, useMedicationOrders, useRecordDose } from "@nexus/services";
import { Badge, EmptyState, Switch } from "@nexus/ui-core";
import { useState } from "react";
import { useRuntime } from "../../app/TenantRuntime";
import { camel, useCalendarDate } from "../m38/SupportPlanList";
import { TimeQueryState } from "../m49/StaffPicker";
import { DoseForm, type RecordDoseMutation } from "./DoseForm";
import { EndOrderForm } from "./EndOrderForm";
import { MedicationOrderForm } from "./MedicationOrderForm";
import { usePatientName } from "./usePatientName";
import { card } from "./VisitsTab";

const DOSE_TONE: Readonly<
  Record<AdministrationOutcome, "success" | "warning" | "danger" | "neutral">
> = {
  given: "success",
  refused: "warning",
  missed: "danger",
  not_available: "neutral",
};

/** Medication orders and the selected order's append-only administration log (M61). */
export function MedicationTab() {
  const t = useText();
  const [activeOnly, setActiveOnly] = useState(true);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [notice, setNotice] = useState<MessageKey | null>(null);
  const recordDose = useRecordDose();
  const ordersFilter = activeOnly ? { active: true } : {};
  const paging = usePageState(JSON.stringify(ordersFilter));
  const orders = useMedicationOrders({ ...ordersFilter, ...pageOf(paging) });
  const items = orders.data?.items ?? [];
  // No default selection: the dose log is a second audited read, so it loads only on a choice.
  const selectedOrder =
    selectedId !== null ? (items.find((order) => order.id === selectedId) ?? null) : null;
  const activeSelection = selectedOrder?.id ?? null;

  return (
    <section className="space-y-4">
      <h2 className="text-section-title font-semibold">{t("m61.tab.medication")}</h2>
      <div aria-live="polite" aria-atomic="true">
        {notice && (
          <p role="status" className="text-body-sm text-text-primary">
            {t(notice)}
          </p>
        )}
      </div>
      <div className="flex min-h-11 flex-wrap items-center justify-between gap-2">
        <Switch
          label={t("m61.medication.activeOnly")}
          checked={activeOnly}
          onCheckedChange={setActiveOnly}
        />
        <MedicationOrderForm onNotice={setNotice} />
      </div>
      {!orders.data ? (
        <TimeQueryState query={orders} />
      ) : items.length === 0 ? (
        <EmptyState title={t("common.empty")} />
      ) : (
        <div className="space-y-4">
          <ul aria-label={t("m61.tab.medication")} className="grid gap-2 sm:grid-cols-2">
            {items.map((order) => (
              <OrderCard
                key={order.id}
                order={order}
                selected={order.id === activeSelection}
                onSelect={() => setSelectedId(order.id)}
              />
            ))}
          </ul>
          <Pager state={paging} data={orders.data} loading={orders.isPlaceholderData} />
          {selectedOrder !== null && (
            <DoseList order={selectedOrder} recordDose={recordDose} onNotice={setNotice} />
          )}
        </div>
      )}
    </section>
  );
}

function OrderCard({
  order,
  selected,
  onSelect,
}: {
  readonly order: MedicationOrder;
  readonly selected: boolean;
  readonly onSelect: () => void;
}) {
  const t = useText();
  const date = useCalendarDate();
  const learner = usePatientName("learner", order.learnerId);

  return (
    <li className={card}>
      <h3>
        <button
          type="button"
          aria-pressed={selected}
          onClick={onSelect}
          className="min-h-11 w-full rounded-md text-start font-semibold text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary"
        >
          {order.name}
        </button>
      </h3>
      <p className="text-body-sm text-text-secondary">{learner}</p>
      <div className="flex flex-wrap gap-2">
        <Badge>{order.dose}</Badge>
        <Badge tone="info">{t(`m61.medication.route.${camel(order.route)}`)}</Badge>
        <Badge>{t(`m61.medication.schedule.${camel(order.schedule)}`)}</Badge>
        {order.consentFileId !== null && (
          <Badge tone="success">{t("m61.medication.consentOnFile")}</Badge>
        )}
      </div>
      <p className="text-body-sm">{order.instructions}</p>
      <p className="text-body-sm text-text-secondary">
        {order.endsOn === null
          ? t("m61.medication.startsOn", { from: date(order.startsOn) })
          : t("m61.medication.period", { from: date(order.startsOn), to: date(order.endsOn) })}
      </p>
      <p className="text-body-sm text-text-secondary">
        {t("m61.medication.storedAt", { place: order.storedAt })}
      </p>
    </li>
  );
}

function DoseList({
  order,
  recordDose,
  onNotice,
}: {
  readonly order: MedicationOrder;
  readonly recordDose: RecordDoseMutation;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const doses = useMedicationAdministrations(order.id);

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-body font-semibold text-text-primary">
          {t("m61.medication.dosesHeading")}
        </h3>
        <div className="flex flex-wrap items-center gap-2">
          <EndOrderForm order={order} onNotice={onNotice} />
          <DoseForm order={order} recordDose={recordDose} onNotice={onNotice} />
        </div>
      </div>
      {!doses.data ? (
        <TimeQueryState query={doses} />
      ) : doses.data.items.length === 0 ? (
        <EmptyState title={t("common.empty")} />
      ) : (
        <ul aria-label={t("m61.medication.dosesHeading")} className="space-y-2">
          {doses.data.items.map((dose) => (
            <DoseRow key={dose.id} dose={dose} />
          ))}
        </ul>
      )}
    </div>
  );
}

function DoseRow({ dose }: { readonly dose: MedicationAdministration }) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;

  return (
    <li className={card}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-body-sm text-text-secondary">
          {formatDateTime(dose.givenAt, { locale: safeLocale, timeZone })}
        </p>
        <Badge tone={DOSE_TONE[dose.outcome]}>
          {t(`m61.medication.outcome.${camel(dose.outcome)}`)}
        </Badge>
      </div>
      {dose.note && <p className="text-body-sm">{dose.note}</p>}
    </li>
  );
}
