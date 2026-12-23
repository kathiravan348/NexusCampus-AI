import type { ExtensionVersion, MarketplaceExtension } from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import {
  useExtensionInstalls,
  useExtensionReviews,
  useMe,
  useRequestExtension,
} from "@nexus/services";
import { ActionResult, ConfirmButton, useOnlineAction } from "../../app/OnlineAction";

interface AskProps {
  readonly extension: MarketplaceExtension;
  /** Newest first. */
  readonly versions: readonly ExtensionVersion[];
}

/** Asks for an extension; only people who may install see it, and only they load the reviews (D242). */
export function AskButton(props: AskProps) {
  const may = useMe().data?.permissions.includes("m76.extensions.install") ?? false;
  return may && props.extension.status === "listed" ? <Ask {...props} /> : null;
}

function Ask({ extension, versions }: AskProps) {
  const t = useText();
  const action = useOnlineAction();
  const ask = useRequestExtension();
  const installs = useExtensionInstalls();
  const reviews = useExtensionReviews();
  const version = versions.find(({ id }) =>
    reviews.data?.items.some((row) => row.versionId === id && row.status === "approved"),
  );
  const open = installs.data?.items.some(
    (row) =>
      row.extensionId === extension.id && row.status !== "rejected" && row.status !== "removed",
  );
  return (
    <div className="space-y-2">
      {version && open === false && (
        <ConfirmButton
          action={action}
          label={t("m76.ask.button")}
          title={t("m76.ask.title", { name: extension.name, version: version.version })}
          description={t("m76.ask.body")}
          onConfirm={() =>
            action.run(() => ask.mutateAsync({ versionId: version.id }), "m76.ask.done")
          }
        />
      )}
      <ActionResult action={action} />
    </div>
  );
}
