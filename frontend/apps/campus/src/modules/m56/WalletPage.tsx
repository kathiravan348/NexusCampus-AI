import { getDirection, useText } from "@nexus/i18n";
import { useMe, useServices } from "@nexus/services";
import { Tabs } from "@nexus/ui-core";
import { useState } from "react";
import { useOnline } from "../../app/RouteGuard";
import { useRuntime } from "../../app/TenantRuntime";
import { Forbidden } from "../../pages/Forbidden";
import { TimeQueryState } from "../m49/StaffPicker";
import { LearnerNamesProvider } from "../m61/usePatientName";
import { AccessTapsTab } from "./AccessTapsTab";
import { CardsTab } from "./CardsTab";
import { WalletsTab } from "./WalletsTab";

/**
 * M56 Campus card & wallet (NEX-522): read-only screens (D192 rule 3, D197).
 * Only the selected tab mounts so cards and access taps load only when opened.
 * Writes and offline taps come with NEX-574 / NEX-575.
 */
export function WalletPage() {
  const t = useText();
  const { locale } = useRuntime();
  const { scope } = useServices();
  const online = useOnline();
  const me = useMe();
  const [tab, setTab] = useState("wallets");
  if (!me.data) return <TimeQueryState query={me} />;

  const { permissions } = me.data;
  const canRead = permissions.includes("m56.wallet.read");
  const canManage = permissions.includes("m56.wallet.manage");
  if (!canRead) return <Forbidden />;

  const canReadLearners = permissions.includes("m13.learner.read");
  const items = [
    { value: "wallets", label: t("m56.tab.wallets"), content: <WalletsTab /> },
    { value: "cards", label: t("m56.tab.cards"), content: <CardsTab /> },
  ];
  if (canManage) {
    items.push({
      value: "access-taps",
      label: t("m56.tab.accessTaps"),
      content: <AccessTapsTab />,
    });
  }

  const tabs = (
    <Tabs
      key={scope ? `${scope.tenantId}:${scope.userId}` : undefined}
      ariaLabel={t("m56.nav.title")}
      className="[&_[role=tab]]:min-h-11 [&_[role=tab]]:min-w-11 [&_[role=tablist]]:h-auto [&_[role=tablist]]:flex-wrap"
      dir={getDirection(locale)}
      value={items.some((item) => item.value === tab) ? tab : items[0]?.value}
      onValueChange={setTab}
      items={items}
    />
  );

  return (
    <div className="min-w-0 space-y-4">
      <header className="space-y-1">
        <h1 className="text-page-title font-semibold text-text-primary">{t("m56.nav.title")}</h1>
        <p className="text-body text-text-secondary">{t("m56.page.intro")}</p>
      </header>
      {!online && (
        <p role="status" className="text-body-sm text-text-secondary">
          {t("m56.page.offline")}
        </p>
      )}
      {canReadLearners ? <LearnerNamesProvider>{tabs}</LearnerNamesProvider> : tabs}
    </div>
  );
}

export default WalletPage;
