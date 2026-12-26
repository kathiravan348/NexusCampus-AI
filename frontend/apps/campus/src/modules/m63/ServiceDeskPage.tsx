import { getDirection, useText } from "@nexus/i18n";
import { useMe, useServiceCatalogueItems, useServiceRequests, useServices } from "@nexus/services";
import { Tabs } from "@nexus/ui-core";
import { useState } from "react";
import { ModuleFigures } from "../../app/ModuleFigures";
import { LastSynced } from "../../app/LastSynced";
import { useOnline } from "../../app/RouteGuard";
import { useRuntime } from "../../app/TenantRuntime";
import { TimeQueryState } from "../m49/StaffPicker";
import { RaiseRequestDialog } from "./RaiseRequestDialog";
import { RequestDetail } from "./RequestDetail";
import { RequestList } from "./RequestList";

export function ServiceDeskPage() {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const { scope } = useServices();
  const me = useMe();
  const online = useOnline();
  const requests = useServiceRequests();
  const catalogue = useServiceCatalogueItems();
  const [tab, setTab] = useState("mine");
  const viewerKey = scope ? `${scope.tenantId}:${scope.userId}` : undefined;
  const viewer = me.data;
  const manager = viewer?.permissions.includes("m63.ticket.manage") ?? false;
  const canWrite = manager || (viewer?.permissions.includes("m63.ticket.create") ?? false);
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone }).format(new Date());
  const visible = requests.data?.items.filter(
    (row) =>
      !row.namedPersonIds.includes(viewer?.person.id ?? "") &&
      (manager || (!row.anonymous && row.raisedByPersonId === viewer?.person.id)),
  );
  const mine = visible?.filter(
    (row) => !row.anonymous && row.raisedByPersonId === viewer?.person.id,
  );
  const items = catalogue.data?.items ?? [];
  const activeTab = manager ? tab : "mine";

  function requestTab(showAll: boolean) {
    if (!viewer) return <TimeQueryState query={me} />;
    const rows = showAll ? visible : mine;
    if (!rows) return <TimeQueryState query={requests} />;
    return (
      <RequestList
        key={viewerKey}
        rows={rows}
        label={t(showAll ? "m63.tab.all" : "m63.tab.mine")}
        renderDetail={(request) => (
          <RequestDetail
            request={request}
            catalogue={items}
            manager={manager}
            canWrite={canWrite}
            own={!request.anonymous && request.raisedByPersonId === viewer.person.id}
          />
        )}
      />
    );
  }

  return (
    <div className="min-w-0 space-y-4 [&_[role=tab]]:min-h-11 [&_[role=tablist]]:h-auto [&_[role=tablist]]:flex-wrap">
      <header className="space-y-1">
        <h1 className="text-page-title font-semibold text-text-primary">{t("m63.nav.title")}</h1>
        <p className="text-body text-text-secondary">{t("m63.page.intro")}</p>
        {!online && (
          <p role="status" className="text-body-sm text-text-secondary">
            {t("m63.page.offline")}
          </p>
        )}
        <LastSynced updatedAt={requests.dataUpdatedAt} />
      </header>
      <ModuleFigures moduleId="M63" />
      {canWrite && viewer && scope && (
        <RaiseRequestDialog
          key={viewerKey}
          catalogue={catalogue}
          audiences={[
            "public",
            ...viewer.roleProfiles
              .filter(
                (profile) =>
                  profile.status === "active" &&
                  profile.effectiveFrom <= today &&
                  (profile.effectiveTo === null || profile.effectiveTo >= today),
              )
              .map((profile) => profile.kind),
          ]}
        />
      )}
      <Tabs
        ariaLabel={t("m63.nav.title")}
        dir={getDirection(locale)}
        value={activeTab}
        onValueChange={setTab}
        items={[
          { value: "mine", label: t("m63.tab.mine"), content: requestTab(false) },
          ...(manager
            ? [{ value: "all", label: t("m63.tab.all"), content: requestTab(true) }]
            : []),
        ]}
      />
    </div>
  );
}

export default ServiceDeskPage;
