import { getDirection, useText } from "@nexus/i18n";
import { useMe, useServices } from "@nexus/services";
import { Tabs } from "@nexus/ui-core";
import { useState } from "react";
import { useRuntime } from "../../app/TenantRuntime";
import { Forbidden } from "../../pages/Forbidden";
import { TimeQueryState } from "../m49/StaffPicker";
import { ConflictsTab } from "./ConflictsTab";
import { EnrolmentsTab } from "./EnrolmentsTab";
import { NodesTab } from "./NodesTab";

/**
 * M79 Edge node console (NEX-680): read only (D245, D256). Health, joining requests and conflicts are each mounted, and
 * requested, only with their own right. The console itself is L0: a stored copy of a node's state would mislead.
 */
export function EdgePage() {
  const t = useText();
  const { locale } = useRuntime();
  const { scope } = useServices();
  const me = useMe();
  const [tab, setTab] = useState("nodes");

  if (!me.data) return <TimeQueryState query={me} />;

  const { permissions } = me.data;
  const may = (...codes: readonly string[]) => codes.some((code) => permissions.includes(code));
  const health = may("m79.edge.read", "m79.edge.manage");
  const enrol = may("m79.edge.manage", "m79.enrolment.decide");
  const conflicts = may("m79.conflicts.resolve");
  if (!health && !enrol && !conflicts) return <Forbidden />;

  const items = [
    { value: "nodes", label: t("m79.tab.nodes"), content: <NodesTab showHealth={health} /> },
    ...(enrol
      ? [{ value: "enrolments", label: t("m79.tab.enrolments"), content: <EnrolmentsTab /> }]
      : []),
    ...(conflicts
      ? [{ value: "conflicts", label: t("m79.tab.conflicts"), content: <ConflictsTab /> }]
      : []),
  ];

  return (
    <div className="min-w-0 space-y-4">
      <header className="space-y-1">
        <h1 className="text-page-title font-semibold text-text-primary">{t("m79.nav.title")}</h1>
        <p className="text-body text-text-secondary">{t("m79.page.intro")}</p>
      </header>
      <Tabs
        key={scope ? `${scope.tenantId}:${scope.userId}` : undefined}
        ariaLabel={t("m79.nav.title")}
        className="[&_[role=tab]]:min-h-11 [&_[role=tab]]:min-w-11 [&_[role=tablist]]:h-auto [&_[role=tablist]]:flex-wrap"
        dir={getDirection(locale)}
        value={items.some((item) => item.value === tab) ? tab : "nodes"}
        onValueChange={setTab}
        items={items}
      />
    </div>
  );
}

export default EdgePage;
