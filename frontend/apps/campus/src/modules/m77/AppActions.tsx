import {
  MobileAppBuildInputSchema,
  MobileAppProfileInputSchema,
  type MobileAppPlatform,
  type MobileAppProfile,
} from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import {
  useChangeMobileApp,
  useMe,
  useRequestAppBuild,
  useSetMobileAppStatus,
} from "@nexus/services";
import { Input, Select } from "@nexus/ui-core";
import { useState } from "react";
import {
  ActionResult,
  ConfirmButton,
  useOnlineAction,
  type OnlineAction,
} from "../../app/OnlineAction";
import { PLATFORM_KEY, useLanguageName } from "./shared";

interface PartProps {
  readonly profile: MobileAppProfile;
  readonly action: OnlineAction;
}

/** Edit, ask for a build, start or retire; a retired app has none of them (D275). */
export function AppActions({ profile }: { readonly profile: MobileAppProfile }) {
  const t = useText();
  const action = useOnlineAction();
  const setStatus = useSetMobileAppStatus();
  const may = useMe().data?.permissions.includes("m77.apps.manage") ?? false;
  const turn = (status: "active" | "retired") => () =>
    action.run(
      () => setStatus.mutateAsync({ id: profile.id, input: { status } }),
      "m77.action.saved",
    );
  if (!may) return null;
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        {profile.status !== "retired" && <EditApp profile={profile} action={action} />}
        {profile.status === "draft" && (
          <ConfirmButton
            action={action}
            label={t("m77.app.start")}
            title={t("m77.app.startTitle", { name: profile.appName })}
            description={t("m77.app.startBody")}
            onConfirm={turn("active")}
          />
        )}
        {profile.status === "active" && (
          <>
            <AskBuild profile={profile} action={action} />
            <ConfirmButton
              action={action}
              label={t("m77.app.retire")}
              title={t("m77.app.retireTitle", { name: profile.appName })}
              description={t("m77.app.retireBody")}
              danger
              onConfirm={turn("retired")}
            />
          </>
        )}
      </div>
      <ActionResult action={action} />
    </div>
  );
}

function EditApp({ profile, action }: PartProps) {
  const t = useText();
  const languageName = useLanguageName();
  const change = useChangeMobileApp();
  const { appName, shortName, defaultLocale } = profile;
  const [form, setForm] = useState({ appName, shortName, defaultLocale });
  const input = MobileAppProfileInputSchema.safeParse(form).data;
  return (
    <ConfirmButton
      action={action}
      label={t("m77.app.edit")}
      confirmLabel={t("common.save")}
      title={t("m77.app.editTitle", { name: appName })}
      description={t("m77.app.editBody")}
      ready={input !== undefined}
      keepOnFailure
      onOpen={() => setForm({ appName, shortName, defaultLocale })}
      onConfirm={async () =>
        input !== undefined &&
        action.run(() => change.mutateAsync({ id: profile.id, input }), "m77.action.saved")
      }
    >
      <div className="space-y-3">
        <Input
          label={t("m77.app.name")}
          className="min-h-11"
          maxLength={30}
          value={form.appName}
          onChange={(event) => setForm({ ...form, appName: event.target.value })}
        />
        <Input
          label={t("m77.app.shortName")}
          className="min-h-11"
          maxLength={12}
          value={form.shortName}
          onChange={(event) => setForm({ ...form, shortName: event.target.value })}
        />
        <Select
          label={t("m77.app.mainLanguage")}
          options={profile.locales.map((value) => ({ value, label: languageName(value) }))}
          value={form.defaultLocale}
          onChange={(event) =>
            setForm({
              ...form,
              defaultLocale:
                profile.locales.find((value) => value === event.target.value) ?? defaultLocale,
            })
          }
        />
        {action.result?.ok === false && <ActionResult action={action} />}
      </div>
    </ConfirmButton>
  );
}

function AskBuild({ profile, action }: PartProps) {
  const t = useText();
  const ask = useRequestAppBuild();
  const blank = { platform: profile.platforms[0]!, version: "" };
  const [form, setForm] = useState<{ platform: MobileAppPlatform; version: string }>(blank);
  const input = MobileAppBuildInputSchema.safeParse({ ...form, profileId: profile.id }).data;
  return (
    <ConfirmButton
      action={action}
      label={t("m77.build.ask")}
      title={t("m77.build.ask")}
      description={t("m77.build.askBody")}
      ready={input !== undefined}
      keepOnFailure
      onOpen={() => setForm(blank)}
      onConfirm={async () =>
        input !== undefined && action.run(() => ask.mutateAsync(input), "m77.build.asked")
      }
    >
      <div className="space-y-3">
        <Select
          label={t("m77.build.platform")}
          options={profile.platforms.map((value) => ({ value, label: t(PLATFORM_KEY[value]) }))}
          value={form.platform}
          onChange={(event) =>
            setForm({ ...form, platform: event.target.value as MobileAppPlatform })
          }
        />
        <Input
          label={t("m77.build.version")}
          className="min-h-11"
          dir="ltr"
          maxLength={14}
          value={form.version}
          onChange={(event) => setForm({ ...form, version: event.target.value.trim() })}
        />
        {action.result?.ok === false && <ActionResult action={action} />}
      </div>
    </ConfirmButton>
  );
}
