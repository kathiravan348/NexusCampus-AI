import { formatDate, isPseudoLocale, SOURCE_LOCALE, useText } from "@nexus/i18n";
import { useCredentialTemplates, useIssuedCredentials, useLearners, useMe } from "@nexus/services";
import { Badge, EmptyState } from "@nexus/ui-core";
import { useRuntime } from "../../app/TenantRuntime";
import { LoadState, readFailed } from "../m35/MasteryList";
import { camel, usePlanLearnerName } from "../m38/SupportPlanList";
import { RevokeCredentialDialog } from "./RevokeCredentialDialog";
import { hasActiveProfile, ShareToggle } from "./ShareToggle";

const STATUS_TONE = { issued: "success", revoked: "danger", expired: "warning" } as const;

export interface CredentialListProps {
  readonly issuer: boolean;
  readonly showLearner: boolean;
  readonly canRevoke?: boolean;
  readonly canShare?: boolean;
}

/**
 * Issued credentials the server lets the viewer see: all for issuers, own for learners, linked minors' for guardians.
 * Never shows the recipient hash, proof or key references; shows revocation reasons to issuers only.
 */
export function CredentialList({ issuer, showLearner, canRevoke, canShare }: CredentialListProps) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const safe = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const date = (instant: string) => formatDate(instant, { locale: safe, timeZone });
  const me = useMe();
  const credentials = useIssuedCredentials();
  const templates = useCredentialTemplates();
  const learners = useLearners();
  const learnerName = usePlanLearnerName();
  const templateName = (id: string) =>
    templates.data?.items.find((row) => row.id === id)?.name ?? t("m45.credentials.unknown");

  if (!credentials.data || readFailed(credentials))
    return <LoadState {...(credentials.isError && { retry: credentials.refetch })} />;

  const allowRevoke =
    canRevoke ??
    (issuer &&
      Boolean(
        me.data && hasActiveProfile(me.data.roleProfiles, me.data.user.tenantId, "staff", timeZone),
      ));
  const allowShare =
    canShare ??
    Boolean(
      me.data && hasActiveProfile(me.data.roleProfiles, me.data.user.tenantId, "learner", timeZone),
    );
  const personId = me.data?.person.id;
  const ownLearnerIds = new Set(
    (learners.data?.items ?? [])
      .filter((learner) => learner.personId === personId)
      .map((learner) => learner.id),
  );

  return (
    <section className="space-y-3" aria-labelledby="m45-credentials-title">
      <h2 id="m45-credentials-title" className="text-section-title font-semibold">
        {t(
          issuer
            ? "m45.credentials.all"
            : showLearner
              ? "m45.credentials.family"
              : "m45.credentials.mine",
        )}
      </h2>
      {credentials.data.items.length === 0 ? (
        <EmptyState title={t("m45.credentials.empty")} />
      ) : (
        <ul aria-label={t("m45.credentials.label")} className="space-y-3">
          {credentials.data.items.map((row, index) => {
            const name = templateName(row.templateId);
            const headingId = `m45-credential-${row.id}`;
            const isOwn =
              allowShare && (learners.data ? ownLearnerIds.has(row.learnerId) : !showLearner);
            return (
              <li
                key={row.id}
                className="min-w-0 space-y-1 rounded-lg border border-border-default bg-bg-surface p-4"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <h3 id={headingId} className="break-words font-semibold">
                    {name}
                  </h3>
                  <Badge tone={STATUS_TONE[row.status]}>
                    {t(`m45.credentialStatus.${row.status}`)}
                  </Badge>
                </div>
                {showLearner && <p className="break-words">{learnerName(row.learnerId, index)}</p>}
                <p className="text-body-sm">
                  {t(`m45.format.${camel(row.format)}`)} ·{" "}
                  {t("m45.credentials.issued", { date: date(row.issuedAt) })}
                  {row.expiresAt &&
                    ` · ${t("m45.credentials.expires", { date: date(row.expiresAt) })}`}
                </p>
                {issuer && row.revokedAt && row.revokedReason && (
                  <p className="break-words text-body-sm">
                    {t("m45.credentials.revoked", {
                      date: date(row.revokedAt),
                      reason: row.revokedReason,
                    })}
                  </p>
                )}
                <p className="break-all text-body-sm text-text-secondary">
                  {t("m45.credentials.code", { code: row.verificationCode })}
                </p>
                {allowRevoke && row.status === "issued" && (
                  <RevokeCredentialDialog
                    credentialId={row.id}
                    credentialName={name}
                    describedBy={headingId}
                  />
                )}
                {isOwn && <ShareToggle credentialId={row.id} describedBy={headingId} />}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
