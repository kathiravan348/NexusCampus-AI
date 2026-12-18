import {
  ContributionKindSchema,
  MatchContributionInputSchema,
  type ContributionKind,
  type Fixture,
  type MatchContribution,
  type SportTeam,
} from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useAddContribution, useMatchContributions } from "@nexus/services";
import { Badge, Button, EmptyState, Input, Modal, Select } from "@nexus/ui-core";
import { useMemo, useState, type FormEvent } from "react";
import { useOnline } from "../../app/RouteGuard";
import { camel } from "../m38/SupportPlanList";
import { TimeQueryState } from "../m49/StaffPicker";
import { usePatientName } from "../m61/usePatientName";
import { m65ErrorKey, serverFieldPaths, useM65Permission } from "./actionError";
import { DialogFooter, FormStatus, useLearnerOptions } from "./TeamsTab";

type ContribField = "value" | "minute";

function ContributionForm({
  fixture,
  team,
  onClose,
  onSuccess,
}: {
  readonly fixture: Fixture;
  readonly team: SportTeam | undefined;
  readonly onClose: () => void;
  readonly onSuccess: () => void;
}) {
  const t = useText();
  const online = useOnline();
  const addContribution = useAddContribution();

  const squadIds = useMemo(() => (team?.squad ?? []).map((m) => m.learnerId), [team]);
  const learnerOptions = useLearnerOptions(squadIds);
  const kindOptions = ContributionKindSchema.options.map((value) => ({
    value,
    label: t(`m65.contribution.kind.${camel(value)}`),
  }));

  const [learnerId, setLearnerId] = useState("");
  const [kind, setKind] = useState<ContributionKind>("goal");
  const [valueText, setValueText] = useState("1");
  const [minuteText, setMinuteText] = useState("");
  const [errors, setErrors] = useState<Partial<Record<ContribField, MessageKey>>>({});
  const [submitError, setSubmitError] = useState<MessageKey | null>(null);

  const effectiveLearnerId = learnerOptions.some((o) => o.value === learnerId)
    ? learnerId
    : (learnerOptions[0]?.value ?? "");

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!online) return setSubmitError("m65.action.offline");
    const next: Partial<Record<ContribField, MessageKey>> = {};
    const parsedVal = /^\d+$/.test(valueText.trim())
      ? Number.parseInt(valueText.trim(), 10)
      : Number.NaN;
    if (!Number.isInteger(parsedVal) || parsedVal < 1 || parsedVal > 500) {
      next.value = "m65.contribution.error.value";
    }
    let minute: number | null = null;
    const minTrimmed = minuteText.trim();
    if (minTrimmed !== "") {
      const parsedMin = /^\d+$/.test(minTrimmed) ? Number.parseInt(minTrimmed, 10) : Number.NaN;
      if (!Number.isInteger(parsedMin) || parsedMin < 0 || parsedMin > 200) {
        next.minute = "m65.contribution.error.minute";
      } else {
        minute = parsedMin;
      }
    }
    if (Object.keys(next).length > 0) return (setErrors(next), setSubmitError(null));

    const parsed = MatchContributionInputSchema.safeParse({
      learnerId: effectiveLearnerId,
      kind,
      value: parsedVal,
      minute,
    });
    if (!parsed.success) return setSubmitError("m65.action.invalid");
    setErrors({});
    setSubmitError(null);
    try {
      await addContribution.mutateAsync({ fixtureId: fixture.id, input: parsed.data });
      onClose();
      onSuccess();
    } catch (err) {
      const paths = serverFieldPaths(err);
      const mapped: Partial<Record<ContribField, MessageKey>> = {};
      if (paths.has("value")) mapped.value = "m65.contribution.error.value";
      if (paths.has("minute")) mapped.minute = "m65.contribution.error.minute";
      if (Object.keys(mapped).length > 0) return (setErrors(mapped), setSubmitError(null));
      setSubmitError(m65ErrorKey(err, { conflictKey: "m65.contribution.conflict" }));
    }
  }

  return (
    <form noValidate onSubmit={(e) => void handleSubmit(e)} className="space-y-3">
      {learnerOptions.length === 0 ? (
        <p className="text-body-sm text-text-secondary">{t("m65.contribution.noSquad")}</p>
      ) : (
        <Select
          label={t("m65.contribution.field.learner")}
          options={learnerOptions}
          value={effectiveLearnerId}
          required
          className="min-h-11"
          onChange={(e) => (setLearnerId(e.target.value), setSubmitError(null))}
        />
      )}
      <Select
        label={t("m65.contribution.field.kind")}
        options={kindOptions}
        value={kind}
        className="min-h-11"
        onChange={(e) => (setKind(e.target.value as ContributionKind), setSubmitError(null))}
      />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Input
          type="number"
          min={1}
          max={500}
          label={t("m65.contribution.field.value")}
          value={valueText}
          required
          className="min-h-11"
          onChange={(e) => (
            setValueText(e.target.value),
            setErrors((p) => ({ ...p, value: undefined })),
            setSubmitError(null)
          )}
          {...(errors.value ? { error: t(errors.value) } : {})}
        />
        <Input
          type="number"
          min={0}
          max={200}
          label={t("m65.contribution.field.minute")}
          value={minuteText}
          className="min-h-11"
          onChange={(e) => (
            setMinuteText(e.target.value),
            setErrors((p) => ({ ...p, minute: undefined })),
            setSubmitError(null)
          )}
          {...(errors.minute ? { error: t(errors.minute) } : {})}
        />
      </div>
      <FormStatus online={online} error={submitError} />
      <DialogFooter
        busy={addContribution.isPending}
        disabled={!online || learnerOptions.length === 0}
        cancelLabel={t("common.cancel")}
        submitLabel={
          addContribution.isPending ? t("m65.action.saving") : t("m65.contribution.save")
        }
        onCancel={onClose}
      />
    </form>
  );
}

/** Online-only modal to add an append-only match contribution on a played fixture (`m65.sports.manage`). */
export function ContributionDialog({
  fixture,
  team,
  onNotice,
}: {
  readonly fixture: Fixture;
  readonly team: SportTeam | undefined;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const online = useOnline();
  const canManage = useM65Permission("m65.sports.manage");
  const [open, setOpen] = useState(false);

  if (!canManage || fixture.status !== "played") return null;

  return (
    <Modal
      open={open}
      onOpenChange={setOpen}
      trigger={
        <Button variant="secondary" size="sm" className="min-h-11" disabled={!online}>
          {t("m65.contribution.add.open")}
        </Button>
      }
      title={t("m65.contribution.add.title")}
      description={t("m65.contribution.add.description")}
    >
      {open && (
        <ContributionForm
          fixture={fixture}
          team={team}
          onClose={() => setOpen(false)}
          onSuccess={() => onNotice("m65.contribution.added")}
        />
      )}
    </Modal>
  );
}

/** Expandable list of match contributions for a played fixture. */
export function FixtureContributionsList({ fixtureId }: { readonly fixtureId: string }) {
  const t = useText();
  const contributions = useMatchContributions({ fixtureId });

  return (
    <div className="space-y-2 border-t border-border-default pt-2">
      <h4 className="text-body-sm font-medium text-text-primary">
        {t("m65.fixture.contributionsHeading")}
      </h4>
      {!contributions.data ? (
        <TimeQueryState query={contributions} />
      ) : contributions.data.items.length === 0 ? (
        <EmptyState title={t("common.empty")} />
      ) : (
        <ul aria-label={t("m65.fixture.contributionsHeading")} className="space-y-2">
          {contributions.data.items.map((item) => (
            <ContributionRow key={item.id} item={item} />
          ))}
        </ul>
      )}
    </div>
  );
}

function ContributionRow({ item }: { readonly item: MatchContribution }) {
  const t = useText();
  const learnerName = usePatientName("learner", item.learnerId);

  return (
    <li className="min-w-0 rounded-md border border-border-default p-2.5 text-body-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-medium text-text-primary">{learnerName}</span>
          <Badge tone="info">{t(`m65.contribution.kind.${camel(item.kind)}`)}</Badge>
          <span className="text-text-secondary">
            {t("m65.contribution.value", { value: item.value })}
          </span>
        </div>
        <span className="text-text-secondary">
          {item.minute === null
            ? t("m65.common.none")
            : t("m65.contribution.minute", { minute: item.minute })}
        </span>
      </div>
    </li>
  );
}
