import {
  MobileAppReleaseTrackSchema,
  type MobileAppBuild,
  type MobileAppRelease,
  type MobileAppReleaseTrack,
} from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import {
  useCancelAppBuild,
  useMe,
  useSendAppRelease,
  useWithdrawAppRelease,
} from "@nexus/services";
import { Select } from "@nexus/ui-core";
import { useState } from "react";
import { ActionResult, ConfirmButton, useOnlineAction } from "../../app/OnlineAction";

const SENT: readonly MobileAppRelease["status"][] = ["submitted", "in_review", "released"];

/** The tracks a build may still go to: everyone only after testers had it (D275). */
function openTracks(releases: readonly MobileAppRelease[]): MobileAppReleaseTrack[] {
  const tested = releases.some((row) => row.track !== "production" && row.status === "released");
  return MobileAppReleaseTrackSchema.options.filter(
    (track) =>
      (track !== "production" || tested) &&
      !releases.some((row) => row.track === track && SENT.includes(row.status)),
  );
}

/** Stops a build under way, or sends a finished one to a store. */
export function BuildActions({
  build,
  releases,
  inUse,
}: {
  readonly build: MobileAppBuild;
  readonly releases: readonly MobileAppRelease[];
  /** The app is neither a draft nor retired. */
  readonly inUse: boolean;
}) {
  const t = useText();
  const action = useOnlineAction();
  const cancel = useCancelAppBuild();
  const send = useSendAppRelease();
  const held = useMe().data?.permissions ?? [];
  const tracks = openTracks(releases);
  const [chosen, setChosen] = useState<MobileAppReleaseTrack>();
  const track = chosen !== undefined && tracks.includes(chosen) ? chosen : tracks[0];
  const underWay = build.status === "queued" || build.status === "building";
  return (
    <div className="space-y-2">
      {underWay && held.includes("m77.apps.manage") && (
        <ConfirmButton
          action={action}
          label={t("m77.build.stop")}
          title={t("m77.build.stopTitle", { version: build.version })}
          description={t("m77.build.stopBody")}
          danger
          onConfirm={() => action.run(() => cancel.mutateAsync(build.id), "m77.action.saved")}
        />
      )}
      {build.status === "succeeded" && inUse && track && held.includes("m77.releases.submit") && (
        <ConfirmButton
          action={action}
          label={t("m77.release.send")}
          title={t("m77.release.sendTitle", { version: build.version })}
          description={t("m77.release.sendBody")}
          onOpen={() => setChosen(undefined)}
          onConfirm={() =>
            action.run(() => send.mutateAsync({ buildId: build.id, track }), "m77.release.sent")
          }
        >
          <Select
            label={t("m77.release.track")}
            options={tracks.map((value) => ({ value, label: t(`m77.track.${value}`) }))}
            value={track}
            onChange={(event) => setChosen(MobileAppReleaseTrackSchema.parse(event.target.value))}
          />
        </ConfirmButton>
      )}
      <ActionResult action={action} />
    </div>
  );
}

/** Takes a release back while the store has not made it available. */
export function WithdrawRelease({ release }: { readonly release: MobileAppRelease }) {
  const t = useText();
  const action = useOnlineAction();
  const withdraw = useWithdrawAppRelease();
  const may = useMe().data?.permissions.includes("m77.releases.submit") ?? false;
  const open = release.status === "submitted" || release.status === "in_review";
  if (!may) return null;
  return (
    <div className="space-y-2">
      {open && (
        <ConfirmButton
          action={action}
          label={t("m77.release.takeBack")}
          title={t("m77.release.takeBackTitle")}
          description={t("m77.release.takeBackBody")}
          danger
          onConfirm={() => action.run(() => withdraw.mutateAsync(release.id), "m77.action.saved")}
        />
      )}
      <ActionResult action={action} />
    </div>
  );
}
