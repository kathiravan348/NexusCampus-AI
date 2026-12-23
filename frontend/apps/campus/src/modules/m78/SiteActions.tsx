import { Website } from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import { useMe, useSetSiteDomain, useSetSiteStatus } from "@nexus/services";
import { Input } from "@nexus/ui-core";
import { useState } from "react";
import { ActionResult, ConfirmButton, useOnlineAction } from "../../app/OnlineAction";

/** Puts the site online or takes it offline, and sets its own address (D273). */
export function SiteActions({
  site,
  pages,
}: {
  readonly site: Website.Site;
  readonly pages: readonly Website.Page[];
}) {
  const t = useText();
  const action = useOnlineAction();
  const setStatus = useSetSiteStatus();
  const setDomain = useSetSiteDomain();
  const held = useMe().data?.permissions ?? [];
  const [address, setAddress] = useState("");
  const input = Website.SiteDomainInputSchema.safeParse({
    customDomain: address.trim().toLowerCase() || null,
  }).data;
  const online = site.status === "published";
  const ready = pages.some(
    (page) =>
      page.path === "/" && page.locale === site.defaultLocale && page.status === "published",
  );
  const turn = (status: Website.SiteStatusInput["status"]) => () =>
    action.run(() => setStatus.mutateAsync({ id: site.id, input: { status } }), "m78.action.saved");
  const mayPublish = held.includes("m78.pages.publish");
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        {mayPublish && online && (
          <ConfirmButton
            action={action}
            label={t("m78.site.takeOffline")}
            title={t("m78.site.takeOfflineTitle", { name: site.name })}
            description={t("m78.site.takeOfflineBody")}
            danger
            onConfirm={turn("offline")}
          />
        )}
        {mayPublish && !online && ready && (
          <ConfirmButton
            action={action}
            label={t("m78.site.putOnline")}
            title={t("m78.site.putOnlineTitle", { name: site.name })}
            description={t("m78.site.putOnlineBody")}
            onConfirm={turn("published")}
          />
        )}
        {held.includes("m78.website.manage") && (
          <ConfirmButton
            action={action}
            label={t("m78.site.changeAddress")}
            confirmLabel={t("common.save")}
            title={t("m78.site.changeAddress")}
            description={t("m78.site.changeAddressBody")}
            ready={input !== undefined}
            onOpen={() => setAddress(site.customDomain ?? "")}
            onConfirm={async () =>
              input !== undefined &&
              action.run(() => setDomain.mutateAsync({ id: site.id, input }), "m78.action.saved")
            }
          >
            <Input
              label={t("m78.site.addressField")}
              className="min-h-11"
              dir="ltr"
              maxLength={253}
              value={address}
              onChange={(event) => setAddress(event.target.value)}
            />
          </ConfirmButton>
        )}
      </div>
      {mayPublish && !online && !ready && (
        <p className="text-body-sm text-text-secondary">{t("m78.site.needsStartPage")}</p>
      )}
      <ActionResult action={action} />
    </div>
  );
}
