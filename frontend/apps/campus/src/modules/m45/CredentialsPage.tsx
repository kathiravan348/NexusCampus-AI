import { getDirection, useText } from "@nexus/i18n";
import { useIssuedCredentials, useMe } from "@nexus/services";
import { Tabs } from "@nexus/ui-core";
import { useState } from "react";
import { LastSynced } from "../../app/LastSynced";
import { useRuntime } from "../../app/TenantRuntime";
import { LoadState, readFailed } from "../m35/MasteryList";
import { CredentialList } from "./CredentialList";
import { TemplateList } from "./TemplateList";
import { VerifyCode } from "./VerifyCode";

/** Credentials & badges (M45, L2 reads): issued credentials, templates for issuers, and a public code check. */
export function CredentialsPage() {
  const t = useText();
  const { locale } = useRuntime();
  const me = useMe();
  const credentials = useIssuedCredentials();
  const [tab, setTab] = useState("credentials");

  if (!me.data || readFailed(me)) return <LoadState {...(me.isError && { retry: me.refetch })} />;
  const issuer = me.data.permissions.includes("m45.credential.issue");
  const guardian = me.data.roleProfiles.some((profile) => profile.kind === "guardian");

  return (
    <div className="min-w-0 space-y-4">
      <header>
        <h1 className="text-page-title font-semibold text-text-primary">{t("m45.nav.title")}</h1>
        <p className="text-body text-text-secondary">{t("m45.page.intro")}</p>
        <LastSynced updatedAt={credentials.dataUpdatedAt} />
      </header>
      <Tabs
        ariaLabel={t("m45.nav.title")}
        dir={getDirection(locale)}
        value={tab}
        onValueChange={setTab}
        items={[
          {
            value: "credentials",
            label: t("m45.tabs.credentials"),
            content: <CredentialList issuer={issuer} showLearner={issuer || guardian} />,
          },
          ...(issuer
            ? [{ value: "templates", label: t("m45.tabs.templates"), content: <TemplateList /> }]
            : []),
          { value: "verify", label: t("m45.tabs.verify"), content: <VerifyCode /> },
        ]}
      />
    </div>
  );
}

export default CredentialsPage;
