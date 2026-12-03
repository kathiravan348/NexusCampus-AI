import { getDirection, useText } from "@nexus/i18n";
import { useIssuedCredentials, useMe } from "@nexus/services";
import { Button, Tabs } from "@nexus/ui-core";
import { useState } from "react";
import { LastSynced } from "../../app/LastSynced";
import { useOnline } from "../../app/RouteGuard";
import { useRuntime } from "../../app/TenantRuntime";
import { LoadState, readFailed } from "../m35/MasteryList";
import { CredentialList } from "./CredentialList";
import { IssueCredentialForm } from "./IssueCredentialForm";
import { hasActiveProfile } from "./ShareToggle";
import { TemplateList } from "./TemplateList";
import { VerifyCode } from "./VerifyCode";

/**
 * Credentials & badges (M45, L2 reads, online writes): issued credentials, templates for issuers,
 * public code check, and issue / revoke / learner share controls.
 */
export function CredentialsPage() {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const online = useOnline();
  const me = useMe();
  const credentials = useIssuedCredentials();
  const [tab, setTab] = useState("credentials");
  const [issueOpen, setIssueOpen] = useState(false);

  if (!me.data || readFailed(me)) return <LoadState {...(me.isError && { retry: me.refetch })} />;
  const tenantId = me.data.user.tenantId;
  const issuer = me.data.permissions.includes("m45.credential.issue");
  const canIssue = issuer && hasActiveProfile(me.data.roleProfiles, tenantId, "staff", timeZone);
  const guardian = me.data.roleProfiles.some(
    (profile) => profile.tenantId === tenantId && profile.kind === "guardian",
  );
  const canShare = hasActiveProfile(me.data.roleProfiles, tenantId, "learner", timeZone);

  return (
    <div className="min-w-0 space-y-4">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 space-y-1">
          <h1 className="text-page-title font-semibold text-text-primary">{t("m45.nav.title")}</h1>
          <p className="text-body text-text-secondary">{t("m45.page.intro")}</p>
          <LastSynced updatedAt={credentials.dataUpdatedAt} />
        </div>
        {canIssue && (
          <div className="flex shrink-0 flex-col items-start gap-1 sm:items-end">
            <Button className="min-h-11" disabled={!online} onClick={() => setIssueOpen(true)}>
              {t("m45.issue.open")}
            </Button>
            {!online && (
              <p className="text-body-sm text-text-secondary">{t("m45.action.offline")}</p>
            )}
          </div>
        )}
      </header>
      {canIssue && <IssueCredentialForm open={issueOpen} onOpenChange={setIssueOpen} />}
      <Tabs
        ariaLabel={t("m45.nav.title")}
        dir={getDirection(locale)}
        value={tab}
        onValueChange={setTab}
        items={[
          {
            value: "credentials",
            label: t("m45.tabs.credentials"),
            content: (
              <CredentialList
                issuer={issuer}
                showLearner={issuer || guardian}
                canRevoke={canIssue}
                canShare={canShare}
              />
            ),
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
