import { getDirection, useText } from "@nexus/i18n";
import { useCatalogueRecords, useMe } from "@nexus/services";
import { Button, Tabs } from "@nexus/ui-core";
import { useState } from "react";
import { ModuleFigures } from "../../app/ModuleFigures";
import { LastSynced } from "../../app/LastSynced";
import { useRuntime } from "../../app/TenantRuntime";
import { LoadState, readFailed } from "../m35/MasteryList";
import { BorrowerActivity } from "./BorrowerActivity";
import { CatalogueList } from "./CatalogueList";
import { CatalogueRecordView } from "./CatalogueRecordView";
import { CirculationDesk } from "./CirculationDesk";

/** Library (M39, L2 reads): catalogue, the viewer's own borrowing and, for circulation staff, the desk view. */
export function LibraryPage() {
  const t = useText();
  const { locale } = useRuntime();
  const me = useMe();
  const records = useCatalogueRecords();
  const [tab, setTab] = useState("catalogue");
  const [recordId, setRecordId] = useState<string | null>(null);

  if (!me.data || readFailed(me)) return <LoadState {...(me.isError && { retry: me.refetch })} />;
  const desk = me.data.permissions.includes("m39.circulation.manage");
  const catalogue = recordId ? (
    <div className="space-y-4">
      <Button variant="secondary" className="min-h-11" onClick={() => setRecordId(null)}>
        {t("m39.record.back")}
      </Button>
      <CatalogueRecordView recordId={recordId} />
    </div>
  ) : (
    <CatalogueList onOpen={setRecordId} />
  );

  return (
    <div className="min-w-0 space-y-4">
      <header>
        <h1 className="text-page-title font-semibold text-text-primary">{t("m39.nav.title")}</h1>
        <p className="text-body text-text-secondary">{t("m39.page.intro")}</p>
        <LastSynced updatedAt={records.dataUpdatedAt} />
      </header>
      <ModuleFigures moduleId="M39" />
      <Tabs
        ariaLabel={t("m39.nav.title")}
        dir={getDirection(locale)}
        value={tab}
        onValueChange={setTab}
        items={[
          { value: "catalogue", label: t("m39.tabs.catalogue"), content: catalogue },
          { value: "mine", label: t("m39.tabs.mine"), content: <BorrowerActivity /> },
          ...(desk
            ? [{ value: "desk", label: t("m39.tabs.desk"), content: <CirculationDesk /> }]
            : []),
        ]}
      />
    </div>
  );
}

export default LibraryPage;
