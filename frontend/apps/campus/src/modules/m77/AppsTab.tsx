import type { MobileAppBuild, MobileAppProfile, MobileAppRelease } from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useMobileAppBuilds, useMobileAppProfiles, useMobileAppReleases } from "@nexus/services";
import { Badge, EmptyState } from "@nexus/ui-core";
import { TimeQueryState } from "../m49/StaffPicker";
import { AppActions } from "./AppActions";
import { BuildActions, WithdrawRelease } from "./BuildActions";
import { card, MoreRows, PLATFORM_KEY, useFormats, useLanguageName } from "./shared";

const PROFILE = {
  draft: { key: "m77.appStatus.draft", tone: "neutral" },
  active: { key: "m77.appStatus.active", tone: "success" },
  retired: { key: "m77.appStatus.retired", tone: "neutral" },
} as const satisfies Readonly<Record<MobileAppProfile["status"], object>>;

const BUILD = {
  queued: { key: "m77.buildStatus.queued", tone: "neutral" },
  building: { key: "m77.buildStatus.building", tone: "info" },
  succeeded: { key: "m77.buildStatus.succeeded", tone: "success" },
  failed: { key: "m77.buildStatus.failed", tone: "danger" },
  cancelled: { key: "m77.buildStatus.cancelled", tone: "neutral" },
} as const satisfies Readonly<Record<MobileAppBuild["status"], object>>;

const RELEASE = {
  ready: { key: "m77.releaseStatus.ready", tone: "info" },
  submitted: { key: "m77.releaseStatus.submitted", tone: "info" },
  in_review: { key: "m77.releaseStatus.inReview", tone: "info" },
  released: { key: "m77.releaseStatus.released", tone: "success" },
  rejected: { key: "m77.releaseStatus.rejected", tone: "danger" },
  withdrawn: { key: "m77.releaseStatus.withdrawn", tone: "neutral" },
} as const satisfies Readonly<Record<MobileAppRelease["status"], object>>;

/** Only a failure we have a text for is explained; any other key gets the general text. */
const FAILURES = [
  "m77.build.failure.signing",
  "m77.build.failure.compile",
  "m77.build.failure.platform",
] as const satisfies readonly MessageKey[];
const failureText = (key: string): MessageKey =>
  FAILURES.find((known) => known === key) ?? "m77.build.failure.other";

/** Each app with its builds, and where each build was released. */
export function AppsTab() {
  const t = useText();
  const profiles = useMobileAppProfiles();
  const builds = useMobileAppBuilds();
  const releases = useMobileAppReleases();
  const waiting = [profiles, builds, releases].find((query) => !query.data);
  const rows = profiles.data?.items ?? [];
  return (
    <section className="space-y-4">
      <h2 className="text-section-title font-semibold">{t("m77.tab.apps")}</h2>
      {waiting ? (
        <TimeQueryState query={waiting} />
      ) : rows.length === 0 ? (
        <EmptyState title={t("m77.app.empty")} />
      ) : (
        <>
          <ul aria-label={t("m77.tab.apps")} className="space-y-3">
            {rows.map((row) => (
              <AppCard
                key={row.id}
                profile={row}
                builds={builds.data?.items.filter((build) => build.profileId === row.id) ?? []}
                releases={releases.data?.items ?? []}
              />
            ))}
          </ul>
          {profiles.data && <MoreRows page={profiles.data} />}
          {builds.data && <MoreRows page={builds.data} />}
          {releases.data && <MoreRows page={releases.data} />}
        </>
      )}
    </section>
  );
}

function AppCard({
  profile,
  builds,
  releases,
}: {
  readonly profile: MobileAppProfile;
  readonly builds: readonly MobileAppBuild[];
  readonly releases: readonly MobileAppRelease[];
}) {
  const t = useText();
  const languageName = useLanguageName();
  const status = PROFILE[profile.status];
  const newestFirst = [...builds].sort(
    (a, b) => Date.parse(b.requestedAt) - Date.parse(a.requestedAt),
  );
  return (
    <li className={card}>
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="font-semibold text-text-primary">{profile.appName}</h3>
        <Badge tone={status.tone}>{t(status.key)}</Badge>
      </div>
      <p>{profile.platforms.map((platform) => t(PLATFORM_KEY[platform])).join(" · ")}</p>
      <p className="text-body-sm text-text-secondary">
        {t("m77.app.languages", { languages: profile.locales.map(languageName).join(" · ") })}
      </p>
      <p className="text-body-sm text-text-secondary">
        {t("m77.app.id")} <code className="break-all">{profile.bundleId}</code>
      </p>
      <AppActions profile={profile} />
      <h4 className="font-semibold">{t("m77.build.title")}</h4>
      {newestFirst.length === 0 ? (
        <p>{t("m77.build.empty")}</p>
      ) : (
        <ul aria-label={t("m77.build.listOf", { name: profile.appName })} className="space-y-3">
          {newestFirst.map((build) => (
            <BuildRow
              key={build.id}
              build={build}
              inUse={profile.status === "active"}
              releases={releases.filter((release) => release.buildId === build.id)}
            />
          ))}
        </ul>
      )}
    </li>
  );
}

function BuildRow({
  build,
  releases,
  inUse,
}: {
  readonly build: MobileAppBuild;
  readonly inUse: boolean;
  readonly releases: readonly MobileAppRelease[];
}) {
  const t = useText();
  const { time } = useFormats();
  const status = BUILD[build.status];
  return (
    <li className="space-y-1 border-s border-border-default ps-3">
      <div className="flex flex-wrap items-center gap-2">
        <span>
          {t(PLATFORM_KEY[build.platform])} {build.version} ({build.buildNumber})
        </span>
        <Badge tone={status.tone}>{t(status.key)}</Badge>
      </div>
      <p className="text-body-sm text-text-secondary">
        {t("m77.build.requested", { time: time(build.requestedAt) })}
      </p>
      {build.failureKey !== null && <p>{t(failureText(build.failureKey))}</p>}
      {releases.length > 0 && (
        <ul className="space-y-1">
          {releases.map((release) => (
            <li key={release.id} className="space-y-1">
              <div className="flex items-start gap-2">
                <Badge tone={RELEASE[release.status].tone}>{t(RELEASE[release.status].key)}</Badge>
                <span className="min-w-0">{t(`m77.track.${release.track}`)}</span>
              </div>
              {release.rejectionReason !== null && <p>{release.rejectionReason}</p>}
              <WithdrawRelease release={release} />
            </li>
          ))}
        </ul>
      )}
      <BuildActions build={build} releases={releases} inUse={inUse} />
    </li>
  );
}
