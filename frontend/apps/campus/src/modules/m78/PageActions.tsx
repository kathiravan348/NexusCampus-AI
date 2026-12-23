import type { Website } from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import { useMe, usePublishPage, useTakeDownPage } from "@nexus/services";
import { ActionResult, ConfirmButton, useOnlineAction } from "../../app/OnlineAction";

/** Publishes a draft or takes a published page down; only people with the publish right see it. */
export function PageActions({ page }: { readonly page: Website.Page }) {
  const t = useText();
  const action = useOnlineAction();
  const publish = usePublishPage();
  const takeDown = useTakeDownPage();
  const may = useMe().data?.permissions.includes("m78.pages.publish") ?? false;
  if (!may) return null;
  return (
    <div className="space-y-2">
      {page.status === "draft" && (
        <ConfirmButton
          action={action}
          label={t("m78.pageRow.publish")}
          title={t("m78.pageRow.publishTitle", { title: page.title })}
          description={t("m78.pageRow.publishBody")}
          onConfirm={() => action.run(() => publish.mutateAsync(page.id), "m78.action.saved")}
        />
      )}
      {page.status === "published" && (
        <ConfirmButton
          action={action}
          label={t("m78.pageRow.takeDown")}
          title={t("m78.pageRow.takeDownTitle", { title: page.title })}
          description={t("m78.pageRow.takeDownBody")}
          danger
          onConfirm={() => action.run(() => takeDown.mutateAsync(page.id), "m78.action.saved")}
        />
      )}
      <ActionResult action={action} />
    </div>
  );
}
