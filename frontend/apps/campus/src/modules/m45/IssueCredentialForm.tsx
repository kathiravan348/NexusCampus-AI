import type { IssuedCredential, Portfolio, PortfolioEntryKind } from "@nexus/contracts";
import { formatDate, isPseudoLocale, SOURCE_LOCALE, useText, type MessageKey } from "@nexus/i18n";
import {
  useCredentialTemplates,
  useEntitlements,
  useIssueCredential,
  useLearners,
  useMe,
  usePortfolioEntries,
  usePortfolios,
} from "@nexus/services";
import { Button, Checkbox, Modal, Select } from "@nexus/ui-core";
import { useState, type FormEvent } from "react";
import { useOnline } from "../../app/RouteGuard";
import { useRuntime } from "../../app/TenantRuntime";
import { LoadState } from "../m35/MasteryList";
import { usePlanLearnerName } from "../m38/SupportPlanList";
import { m45ErrorKey } from "./ShareToggle";

const MAX_EVIDENCE = 10;
const NOTE = "text-body-sm text-text-secondary";
const ENTRY_KIND_KEY: Readonly<Record<PortfolioEntryKind, MessageKey>> = {
  media: "m91.entryKind.media",
  observation: "m91.entryKind.observation",
  assignment_submission: "m91.entryKind.assignmentSubmission",
  credential: "m91.entryKind.credential",
  reflection: "m91.entryKind.reflection",
};

interface EvidenceProps {
  readonly selected: readonly string[];
  readonly onToggle: (id: string, checked: boolean) => void;
}

function PortfolioEntriesList({
  portfolio,
  showTitle,
  selected,
  onToggle,
}: EvidenceProps & { readonly portfolio: Portfolio; readonly showTitle: boolean }) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const safe = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const entries = usePortfolioEntries(portfolio.id);
  if (entries.isPending) return <p className={NOTE}>{t("common.loading")}</p>;
  if (entries.isError || !entries.data || entries.data.items.length === 0)
    return <p className={NOTE}>{t("m45.issue.noEvidence")}</p>;
  return (
    <div className="space-y-2">
      {showTitle && (
        <p className="text-body-sm font-semibold text-text-primary">{portfolio.title}</p>
      )}
      <ul className="space-y-2">
        {entries.data.items.map((entry) => {
          const checked = selected.includes(entry.id);
          return (
            <li key={entry.id}>
              <Checkbox
                label={t("m45.issue.evidenceItem", {
                  kind: t(ENTRY_KIND_KEY[entry.kind]),
                  date: formatDate(entry.addedAt, { locale: safe, timeZone }),
                })}
                checked={checked}
                disabled={!checked && selected.length >= MAX_EVIDENCE}
                onCheckedChange={(next) => onToggle(entry.id, next === true)}
                containerClassName="min-h-11 justify-center rounded-md border border-border-default bg-bg-surface px-3 py-2"
                {...(entry.reflection ? { description: entry.reflection } : {})}
              />
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function LearnerEvidence({
  learnerId,
  selected,
  onToggle,
}: EvidenceProps & { readonly learnerId: string }) {
  const t = useText();
  const portfolios = usePortfolios(learnerId);
  if (portfolios.isPending) return <p className={NOTE}>{t("common.loading")}</p>;
  if (portfolios.isError || !portfolios.data || portfolios.data.items.length === 0)
    return <p className={NOTE}>{t("m45.issue.noEvidence")}</p>;
  const showTitle = portfolios.data.items.length > 1;
  return (
    <div className="space-y-3">
      {portfolios.data.items.map((portfolio) => (
        <PortfolioEntriesList
          key={portfolio.id}
          portfolio={portfolio}
          showTitle={showTitle}
          selected={selected}
          onToggle={onToggle}
        />
      ))}
    </div>
  );
}

function IssueBody({ onClose }: { readonly onClose: () => void }) {
  const t = useText();
  const online = useOnline();
  const me = useMe();
  const entitlements = useEntitlements();
  const templates = useCredentialTemplates();
  const learners = useLearners();
  const learnerName = usePlanLearnerName();
  const issue = useIssueCredential();

  const [templateId, setTemplateId] = useState("");
  const [learnerId, setLearnerId] = useState("");
  const [evidenceIds, setEvidenceIds] = useState<string[]>([]);
  const [errors, setErrors] = useState<{
    template?: MessageKey;
    learner?: MessageKey;
    submit?: MessageKey;
  }>({});
  const [issued, setIssued] = useState<IssuedCredential | null>(null);
  const retry = () => {
    void templates.refetch();
    void learners.refetch();
  };
  if (templates.isError || learners.isError) return <LoadState retry={retry} />;
  if (templates.isPending || learners.isPending)
    return (
      <p role="status" className={NOTE}>
        {t("common.loading")}
      </p>
    );

  const activeTemplates = (templates.data?.items ?? []).filter((row) => row.status === "active");
  const m91Enabled =
    (entitlements.data?.items.some((item) => item.moduleId === "M91" && item.enabled) ?? false) &&
    (me.data?.permissions.includes("m91.portfolio.read") ?? false);

  if (issued)
    return (
      <div role="status" className="space-y-4">
        <p className="font-semibold text-success-text">{t("m45.issue.success")}</p>
        <p className="break-all text-body-sm text-text-primary">
          {t("m45.credentials.code", { code: issued.verificationCode })}
        </p>
        <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
          <Button
            variant="secondary"
            className="min-h-11"
            onClick={() => {
              setTemplateId("");
              setLearnerId("");
              setEvidenceIds([]);
              setErrors({});
              setIssued(null);
            }}
          >
            {t("m45.issue.another")}
          </Button>
          <Button className="min-h-11" onClick={onClose}>
            {t("common.close")}
          </Button>
        </div>
      </div>
    );

  function toggleEvidence(id: string, checked: boolean) {
    setErrors(({ template, learner }) => ({
      ...(template ? { template } : {}),
      ...(learner ? { learner } : {}),
    }));
    setEvidenceIds((current) => {
      if (!checked) return current.filter((item) => item !== id);
      if (current.includes(id) || current.length >= MAX_EVIDENCE) return current;
      return [...current, id];
    });
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!online) return setErrors({ submit: "m45.action.offline" });
    const next: { template?: MessageKey; learner?: MessageKey } = {};
    if (templateId === "") next.template = "m45.issue.templateRequired";
    if (learnerId === "") next.learner = "m45.issue.learnerRequired";
    if (next.template || next.learner) return setErrors(next);
    setErrors({});
    try {
      setIssued(await issue.mutateAsync({ templateId, learnerId, evidenceEntryIds: evidenceIds }));
    } catch (err) {
      setErrors({ submit: m45ErrorKey(err, "m45.issue.conflict") });
    }
  }

  return (
    <form noValidate onSubmit={(event) => void handleSubmit(event)} className="space-y-4">
      <Select
        label={t("m45.issue.template")}
        placeholder={t("m45.issue.chooseTemplate")}
        value={templateId}
        required
        className="min-h-11"
        disabled={activeTemplates.length === 0}
        options={activeTemplates.map((row) => ({ value: row.id, label: row.name }))}
        onChange={(event) => {
          setTemplateId(event.target.value);
          setErrors(({ learner }) => (learner ? { learner } : {}));
        }}
        {...(errors.template ? { error: t(errors.template) } : {})}
      />
      {activeTemplates.length === 0 && <p className={NOTE}>{t("m45.issue.noTemplates")}</p>}
      <Select
        label={t("m45.issue.learner")}
        placeholder={t("m45.issue.chooseLearner")}
        value={learnerId}
        required
        className="min-h-11"
        options={(learners.data?.items ?? []).map((row, index) => ({
          value: row.id,
          label: learnerName(row.id, index),
        }))}
        onChange={(event) => {
          setLearnerId(event.target.value);
          setEvidenceIds([]);
          setErrors(({ template }) => (template ? { template } : {}));
        }}
        {...(errors.learner ? { error: t(errors.learner) } : {})}
      />
      <fieldset className="space-y-2">
        <legend className="text-body-sm font-semibold text-text-primary">
          {t("m45.issue.evidence")}
        </legend>
        <p aria-live="polite" className={NOTE}>
          {t("m45.issue.evidenceCount", { count: evidenceIds.length, max: MAX_EVIDENCE })}
        </p>
        {learnerId === "" ? (
          <p className={NOTE}>{t("m45.issue.evidencePickLearner")}</p>
        ) : entitlements.isPending || me.isPending ? (
          <p className={NOTE}>{t("common.loading")}</p>
        ) : !m91Enabled ? (
          <p className={NOTE}>{t("m45.issue.noEvidence")}</p>
        ) : (
          <LearnerEvidence learnerId={learnerId} selected={evidenceIds} onToggle={toggleEvidence} />
        )}
        {evidenceIds.length >= MAX_EVIDENCE && (
          <p className={NOTE}>{t("m45.issue.evidenceLimit")}</p>
        )}
      </fieldset>
      {!online && <p className={NOTE}>{t("m45.action.offline")}</p>}
      {errors.submit && (
        <p role="alert" className="text-body-sm text-danger-text">
          {t(errors.submit)}
        </p>
      )}
      <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
        <Button
          variant="secondary"
          className="min-h-11"
          disabled={issue.isPending}
          onClick={onClose}
        >
          {t("common.cancel")}
        </Button>
        <Button
          type="submit"
          className="min-h-11"
          disabled={!online || issue.isPending || activeTemplates.length === 0}
        >
          {issue.isPending ? t("m45.action.saving") : t("m45.issue.submit")}
        </Button>
      </div>
    </form>
  );
}

/**
 * Issuer modal to award a credential from an active template to a learner with up to 10 M91 portfolio entries
 * as evidence (NEX-317, D111). Online only.
 */
export function IssueCredentialForm({
  open,
  onOpenChange,
}: {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
}) {
  const t = useText();
  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title={t("m45.issue.title")}
      description={t("m45.issue.intro")}
    >
      {open && <IssueBody onClose={() => onOpenChange(false)} />}
    </Modal>
  );
}
