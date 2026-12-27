import { getDirection, useText } from "@nexus/i18n";
import { useMe, usePortfolios } from "@nexus/services";
import { Tabs, type TabItem } from "@nexus/ui-core";
import { LastSynced } from "../../app/LastSynced";
import { useLearnersReady } from "../../app/PersonField";
import { useRuntime } from "../../app/TenantRuntime";
import { LoadState, readFailed } from "../m35/MasteryList";
import { MediaConsentForm } from "./MediaConsentForm";
import { MediaLibrary } from "./MediaLibrary";
import { PortfolioView } from "./PortfolioView";

/** Portfolios and media (M91): portfolios for everyone with access, the media library for staff, sharing answers for guardians. */
export function PortfolioPage() {
  const t = useText();
  const { locale } = useRuntime();
  const me = useMe();
  const portfolios = usePortfolios();

  useLearnersReady(me.data !== undefined && !me.data.permissions.includes("m91.media.read"));

  if (!me.data || readFailed(me)) return <LoadState {...(me.isError && { retry: me.refetch })} />;
  const viewer = me.data;
  const staffMedia = viewer.permissions.includes("m91.media.read");
  const guardian =
    !staffMedia &&
    viewer.roleProfiles.some(
      (p) => p.tenantId === viewer.user.tenantId && p.kind === "guardian" && p.status === "active",
    );
  const items: TabItem[] = [
    { value: "portfolios", label: t("m91.tab.portfolios"), content: <PortfolioView /> },
  ];
  if (staffMedia)
    items.push({ value: "media", label: t("m91.tab.media"), content: <MediaLibrary /> });
  if (guardian)
    items.push({ value: "sharing", label: t("m91.tab.sharing"), content: <MediaConsentForm /> });

  return (
    <div className="min-w-0 space-y-4">
      <header>
        <h1 className="text-page-title font-semibold text-text-primary">{t("m91.nav.title")}</h1>
        <p className="text-body text-text-secondary">{t("m91.page.intro")}</p>
        <LastSynced updatedAt={portfolios.dataUpdatedAt} />
      </header>
      <Tabs ariaLabel={t("m91.page.tabs")} dir={getDirection(locale)} items={items} />
    </div>
  );
}

export default PortfolioPage;
