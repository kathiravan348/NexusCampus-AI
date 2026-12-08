import {
  PolicyAcknowledgementInputSchema,
  type PolicyAudience,
  type PolicyVersion,
} from "@nexus/contracts";
import { formatNumber, isPseudoLocale, SOURCE_LOCALE, useText } from "@nexus/i18n";
import { listOutbox } from "@nexus/offline";
import {
  useAcknowledgePolicy,
  usePolicies,
  usePolicyAcknowledgements,
  usePolicyVersions,
  useServices,
  type useMe,
} from "@nexus/services";
import { Badge, EmptyState } from "@nexus/ui-core";
import { useEffect, useRef, useState } from "react";
import { useRuntime } from "../../app/TenantRuntime";
import { camel, useCalendarDate } from "../m38/SupportPlanList";
import { TimeQueryState } from "../m49/StaffPicker";
import { PolicyActions } from "./PolicyActions";

type Profiles = NonNullable<ReturnType<typeof useMe>["data"]>["roleProfiles"];

const audienceKind = {
  all_staff: "staff",
  teaching_staff: "staff",
  governors: "staff",
  learners: "learner",
  guardians: "guardian",
} satisfies Record<PolicyAudience, Profiles[number]["kind"]>;

export function PoliciesTab({
  online,
  canManage,
  canAcknowledge,
  canReadBodies,
  profiles,
}: {
  readonly online: boolean;
  readonly canManage: boolean;
  readonly canAcknowledge: boolean;
  readonly canReadBodies: boolean;
  readonly profiles: Profiles;
}) {
  const t = useText();
  const { db, scope } = useServices();
  const tenantId = scope?.tenantId;
  const userId = scope?.userId;
  const { locale, timeZone } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const date = useCalendarDate();
  const policies = usePolicies();
  const versions = usePolicyVersions();
  const acknowledgements = usePolicyAcknowledgements();
  const acknowledge = useAcknowledgePolicy();
  const [queued, setQueued] = useState<ReadonlySet<string> | null>(null);
  const [queueUnavailable, setQueueUnavailable] = useState(false);
  const [saved, setSaved] = useState<ReadonlySet<string>>(new Set());
  const submitted = useRef(new Set<string>());
  const clientIds = useRef(new Map<string, string>());
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (!canAcknowledge || !tenantId || !userId) return;
    let active = true;
    void listOutbox(db, { tenantId, userId })
      .then((entries) => {
        if (!active) return;
        const ids = entries.flatMap((entry) => {
          if (entry.operation !== "policy.acknowledge") return [];
          const input = PolicyAcknowledgementInputSchema.safeParse(entry.payload);
          return input.success ? [input.data.policyVersionId] : [];
        });
        setQueued(new Set(ids));
      })
      .catch(() => {
        if (active) setQueueUnavailable(true);
      });
    return () => {
      active = false;
    };
  }, [canAcknowledge, db, tenantId, userId]);

  const today = new Intl.DateTimeFormat("sv-SE", { timeZone }).format();
  const kinds = new Set(
    profiles
      .filter(
        (profile) =>
          profile.status === "active" &&
          profile.effectiveFrom <= today &&
          (profile.effectiveTo === null || profile.effectiveTo >= today),
      )
      .map((profile) => profile.kind),
  );
  const subjects = new Set(profiles.map(({ kind, id }) => `${kind}:${id}`));
  const own = new Set(
    acknowledgements.data?.items
      .filter((row) => !canManage || subjects.has(`${row.subject.kind}:${row.subject.id}`))
      .map((row) => row.policyVersionId),
  );

  async function send(versionId: string) {
    if (submitted.current.has(versionId)) return true;
    const clientId = clientIds.current.get(versionId) ?? globalThis.crypto.randomUUID();
    clientIds.current.set(versionId, clientId);
    submitted.current.add(versionId);
    try {
      const result = await acknowledge.mutateAsync({ policyVersionId: versionId, clientId });
      if (result.queued) setQueued((previous) => new Set(previous).add(versionId));
      else setSaved((previous) => new Set(previous).add(versionId));
      return result.queued;
    } catch (error) {
      submitted.current.delete(versionId);
      throw error;
    }
  }

  function acknowledgementState(version: PolicyVersion) {
    if (own.has(version.id) || saved.has(version.id)) return "acknowledged";
    if (queued?.has(version.id)) return "queued";
    if (
      acknowledgements.data &&
      version.status === "approved" &&
      version.acknowledgementRequired &&
      version.audiences.some((audience) => kinds.has(audienceKind[audience]))
    ) {
      return "needed";
    }
    return null;
  }

  const active = policies.data?.items.filter((policy) => policy.active);
  return (
    <section className="space-y-3">
      <h2 ref={heading} tabIndex={-1} className="text-section-title font-semibold">
        {t("m90.tab.policies")}
      </h2>
      {canAcknowledge && queueUnavailable && <p role="alert">{t("common.error")}</p>}
      {!active ? (
        <TimeQueryState query={policies} />
      ) : active.length === 0 ? (
        <EmptyState title={t("common.empty")} />
      ) : (
        <ul aria-label={t("m90.tab.policies")} className="space-y-3">
          {active.map((policy) => {
            const rows = versions.data?.items
              .filter((row) => row.policyId === policy.id && (canManage || row.status !== "draft"))
              .sort((a, b) => b.version - a.version);
            const current = rows?.find((row) => row.status === "approved");
            return (
              <li
                key={policy.id}
                className="min-w-0 space-y-3 break-words rounded-lg border border-border-default p-3"
              >
                <header className="space-y-1">
                  <h3 className="font-semibold">{policy.title}</h3>
                  <p>{policy.code}</p>
                  <Badge>{t(`m90.policy.category.${camel(policy.category)}`)}</Badge>
                </header>
                {current && (
                  <div>
                    <p>
                      {t("m90.policy.currentVersion", {
                        number: formatNumber(current.version, safeLocale),
                      })}
                    </p>
                    {current.effectiveFrom && (
                      <p>{t("m90.policy.effectiveFrom", { date: date(current.effectiveFrom) })}</p>
                    )}
                    {current.nextReviewOn && (
                      <p>{t("m90.policy.nextReview", { date: date(current.nextReviewOn) })}</p>
                    )}
                  </div>
                )}
                <h4 className="font-semibold">{t("m90.policy.versions")}</h4>
                {!rows ? (
                  <TimeQueryState query={versions} />
                ) : rows.length === 0 ? (
                  <EmptyState title={t("common.empty")} />
                ) : (
                  <ul aria-label={t("m90.policy.versions")} className="space-y-2">
                    {rows.map((row) => {
                      const state = acknowledgementState(row);
                      return (
                        <li key={row.id} className="space-y-2 border-t border-border-default pt-2">
                          <p>
                            {t("m90.policy.version", {
                              number: formatNumber(row.version, safeLocale),
                            })}
                          </p>
                          <Badge>{t(`m90.policy.status.${row.status}`)}</Badge>
                          <p className="whitespace-pre-wrap">{row.changeSummary}</p>
                          {row.effectiveFrom && (
                            <p>
                              {t("m90.policy.effectiveFrom", { date: date(row.effectiveFrom) })}
                            </p>
                          )}
                          {state && <p role="status">{t(`m90.policy.${state}`)}</p>}
                          {(canManage || canAcknowledge) && (
                            <PolicyActions
                              version={row}
                              online={online}
                              canApprove={canManage}
                              canReadBodies={canReadBodies}
                              acknowledge={
                                canAcknowledge && queued && state === "needed"
                                  ? () => send(row.id)
                                  : undefined
                              }
                              focusTarget={heading}
                            />
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}
                {current?.acknowledgementRequired && !acknowledgements.data && (
                  <TimeQueryState query={acknowledgements} />
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
