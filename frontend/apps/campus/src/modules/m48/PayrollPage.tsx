import { getDirection, useText } from "@nexus/i18n";
import { useMe } from "@nexus/services";
import { EmptyState, Tabs } from "@nexus/ui-core";
import { WifiOff } from "lucide-react";
import { useState } from "react";
import { ModuleFigures } from "../../app/ModuleFigures";
import { useOnline } from "../../app/RouteGuard";
import { useRuntime } from "../../app/TenantRuntime";
import { readFailed } from "../m35/MasteryList";
import { MyPayslips, PayrollQueryState } from "./MyPayslips";
import { PayrollOutputsTab } from "./PayrollOutputsTab";
import { PayRunsTab } from "./PayRunsTab";

/**
 * Payroll (M48, L0 online-only reads): own published payslips for staff, plus pay runs,
 * run payslips, AI anomaly flags, statutory filings and bank payment file metadata for payroll roles.
 */
export function PayrollPage() {
  const t = useText();
  const { locale } = useRuntime();
  const online = useOnline();
  const me = useMe();
  const [tab, setTab] = useState("mine");

  const permissions = me.data?.permissions ?? [];
  const canReadPayroll = permissions.includes("m48.payroll.read");
  const canManageFilings = permissions.includes("m48.filing.manage");
  const canReadOutputs = canReadPayroll || canManageFilings;
  const canReadStaff = permissions.includes("m47.staff.read");

  const ownStaffProfileId =
    me.data?.roleProfiles.find(
      (profile) => profile.kind === "staff" && profile.personId === me.data.person.id,
    )?.id ?? null;

  const validTabs = [
    "mine",
    ...(canReadPayroll ? ["runs"] : []),
    ...(canReadOutputs ? ["outputs"] : []),
  ];
  const activeTab = validTabs.includes(tab) ? tab : "mine";

  return (
    <div className="min-w-0 space-y-4">
      <header className="min-w-0 space-y-1">
        <h1 className="text-page-title font-semibold text-text-primary">{t("m48.nav.title")}</h1>
        <p className="text-body text-text-secondary">{t("m48.page.intro")}</p>
      </header>
      <ModuleFigures moduleId="M48" />
      {!online ? (
        <EmptyState icon={<WifiOff className="h-6 w-6" />} title={t("m48.offline.title")} />
      ) : !me.data || readFailed(me) ? (
        <PayrollQueryState query={me} />
      ) : (
        <Tabs
          ariaLabel={t("m48.page.tabs")}
          dir={getDirection(locale)}
          value={activeTab}
          onValueChange={setTab}
          items={[
            {
              value: "mine",
              label: t("m48.tab.myPayslips"),
              content: (
                <MyPayslips ownStaffProfileId={ownStaffProfileId} canReadPayroll={canReadPayroll} />
              ),
            },
            ...(canReadPayroll
              ? [
                  {
                    value: "runs",
                    label: t("m48.tab.payRuns"),
                    content: <PayRunsTab canReadStaff={canReadStaff} />,
                  },
                ]
              : []),
            ...(canReadOutputs
              ? [
                  {
                    value: "outputs",
                    label: t("m48.tab.outputs"),
                    content: <PayrollOutputsTab canReadPayroll={canReadPayroll} />,
                  },
                ]
              : []),
          ]}
        />
      )}
    </div>
  );
}

export default PayrollPage;
