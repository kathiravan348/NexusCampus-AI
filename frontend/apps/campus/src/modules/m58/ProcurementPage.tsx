import { getDirection, useText } from "@nexus/i18n";
import { useEntitlements, useMe, useVendors } from "@nexus/services";
import { Badge, EmptyState, Tabs } from "@nexus/ui-core";
import { useId, useState } from "react";
import { ModuleFigures } from "../../app/ModuleFigures";
import { useOnline } from "../../app/RouteGuard";
import { useRuntime } from "../../app/TenantRuntime";
import { readFailed } from "../m35/MasteryList";
import { camel } from "../m38/SupportPlanList";
import { TimeQueryState } from "../m49/StaffPicker";
import { InvoicesTab } from "./InvoicesTab";
import { OrdersTab } from "./OrdersTab";
import { RequisitionsTab } from "./RequisitionsTab";

const VENDOR_STATUS_TONE = { active: "success", blocked: "danger" } as const;

function VendorsSection({ vendors }: { readonly vendors: ReturnType<typeof useVendors> }) {
  const t = useText();
  const headingId = useId();

  return (
    <section aria-labelledby={headingId} className="space-y-3">
      <h2 id={headingId} className="text-section-title font-semibold text-text-primary">
        {t("m58.vendors.title")}
      </h2>
      {!vendors.data || readFailed(vendors) ? (
        <TimeQueryState query={vendors} />
      ) : vendors.data.items.length === 0 ? (
        <EmptyState title={t("m58.vendors.empty")} />
      ) : (
        <ul aria-label={t("m58.vendors.title")} className="space-y-3">
          {vendors.data.items.map((vendor) => (
            <li
              key={vendor.id}
              className="min-w-0 space-y-1 rounded-lg border border-border-default bg-bg-surface p-4"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <h3 className="break-words font-semibold text-text-primary">{vendor.name}</h3>
                <Badge tone={VENDOR_STATUS_TONE[vendor.status]}>
                  {t(`m58.vendorStatus.${camel(vendor.status)}`)}
                </Badge>
              </div>
              <p className="text-body-sm text-text-secondary">
                {t("m58.vendors.code", { code: vendor.code })}
              </p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/**
 * Procurement & vendors (M58, L1 cached reads): vendors and own purchase requisitions
 * for staff with read access, plus all requisitions, vendor quotes, AI quote comparison,
 * purchase orders and goods receipts for procurement managers, and vendor invoices with
 * 3-way matching for procurement managers and invoice matchers.
 */
export function ProcurementPage() {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const online = useOnline();
  const me = useMe();
  const entitlements = useEntitlements();
  const vendors = useVendors();
  const [tab, setTab] = useState("requisitions");
  const [raisedOrder, setRaisedOrder] = useState<{ id: string; viewer: string } | null>(null);

  if (!me.data || readFailed(me)) return <TimeQueryState query={me} />;

  const permissions = me.data.permissions;
  const canManage = permissions.includes("m58.procurement.manage");
  const staffProfiles = me.data.roleProfiles.filter(
    (profile) => profile.kind === "staff" && profile.personId === me.data.person.id,
  );
  const dateParts = new Intl.DateTimeFormat("en", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts();
  const datePart = (type: Intl.DateTimeFormatPartTypes) =>
    dateParts.find((part) => part.type === type)?.value;
  const today = `${datePart("year")}-${datePart("month")}-${datePart("day")}`;
  const staffProfileId =
    staffProfiles.find(
      (profile) =>
        profile.status === "active" &&
        profile.effectiveFrom <= today &&
        (profile.effectiveTo === null || profile.effectiveTo >= today),
    )?.id ?? null;
  const canRequest =
    staffProfileId !== null && (canManage || permissions.includes("m58.requisition.create"));
  const canReadStock =
    permissions.includes("m57.inventory.read") &&
    entitlements.data?.items.some(({ moduleId, enabled }) => moduleId === "M57" && enabled) ===
      true;
  const canMatchInvoices = canManage || permissions.includes("m58.invoice.match");
  const viewer = `${me.data.person.tenantId}:${me.data.user.id}`;
  const vendorItems = readFailed(vendors) ? [] : (vendors.data?.items ?? []);
  const vendorsById = new Map(vendorItems.map((vendor) => [vendor.id, vendor]));

  const validTabs = [
    "requisitions",
    ...(canManage ? ["orders"] : []),
    ...(canMatchInvoices ? ["invoices"] : []),
  ];
  const activeTab = validTabs.includes(tab) ? tab : "requisitions";

  return (
    <div className="min-w-0 space-y-4">
      <header className="min-w-0 space-y-1">
        <h1 className="text-page-title font-semibold text-text-primary">{t("m58.nav.title")}</h1>
        <p className="text-body text-text-secondary">{t("m58.page.intro")}</p>
      </header>
      <ModuleFigures moduleId="M58" />
      {!online && (
        <p role="status" className="text-body-sm text-text-secondary">
          {t("m58.offline.note")}
        </p>
      )}
      <Tabs
        ariaLabel={t("m58.page.tabs")}
        className="[&_[role=tab]]:min-h-14 [&_[role=tab]]:min-w-14"
        dir={getDirection(locale)}
        value={activeTab}
        onValueChange={(value) => {
          setRaisedOrder(null);
          setTab(value);
        }}
        items={[
          {
            value: "requisitions",
            label: t("m58.tab.requisitions"),
            content: (
              <div className="min-w-0 space-y-6">
                <VendorsSection vendors={vendors} />
                <RequisitionsTab
                  key={viewer}
                  canManage={canManage}
                  canRequest={canRequest}
                  canReadStock={canReadStock}
                  staffProfileId={staffProfileId}
                  ownProfileIds={new Set(staffProfiles.map(({ id }) => id))}
                  vendorsById={vendorsById}
                  today={today}
                  onOrderRaised={(id) => {
                    setRaisedOrder({ id, viewer });
                    setTab("orders");
                  }}
                />
              </div>
            ),
          },
          ...(canManage
            ? [
                {
                  value: "orders",
                  label: t("m58.tab.orders"),
                  content: (
                    <OrdersTab
                      key={viewer}
                      vendorsById={vendorsById}
                      canManage={staffProfileId !== null}
                      canReadStock={canReadStock}
                      openedOrderId={raisedOrder?.viewer === viewer ? raisedOrder.id : null}
                    />
                  ),
                },
              ]
            : []),
          ...(canMatchInvoices
            ? [
                {
                  value: "invoices",
                  label: t("m58.tab.invoices"),
                  content: (
                    <InvoicesTab
                      key={viewer}
                      vendorsById={vendorsById}
                      canManage={canManage && staffProfileId !== null}
                      canDecide={staffProfileId !== null}
                    />
                  ),
                },
              ]
            : []),
        ]}
      />
    </div>
  );
}

export default ProcurementPage;
