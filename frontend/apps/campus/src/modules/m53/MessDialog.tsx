import {
  DietTagSchema,
  MealServiceSchema,
  MessSubscriptionInputSchema,
  type DietTag,
  type HostelBlock,
  type MealService,
  type MessSubscription,
} from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import {
  useAddMessSubscription,
  useLearners,
  usePeople,
  useUpdateMessSubscription,
} from "@nexus/services";
import { Button, Input, Modal, Select } from "@nexus/ui-core";
import { useMemo, useState, type FormEvent } from "react";
import { useOnline } from "../../app/RouteGuard";
import { useRuntime } from "../../app/TenantRuntime";
import { camel } from "../m38/SupportPlanList";
import { dayIn } from "../m41/SessionSchedule";
import { m53ErrorKey, serverFieldPaths, useM53Permission } from "./actionError";

type FieldName = "learnerId" | "blockId" | "services" | "fromDate" | "toDate";
type FieldErrors = Partial<Record<FieldName, MessageKey>>;

function MessForm({
  subscription,
  blocks,
  onClose,
  onSuccess,
}: {
  readonly subscription?: MessSubscription;
  readonly blocks: readonly HostelBlock[];
  readonly onClose: () => void;
  readonly onSuccess: (key: MessageKey) => void;
}) {
  const t = useText();
  const online = useOnline();
  const { timeZone } = useRuntime();
  const today = dayIn(timeZone, new Date());
  const learners = useLearners();
  const people = usePeople();
  const addSub = useAddMessSubscription();
  const updateSub = useUpdateMessSubscription();
  const pending = addSub.isPending || updateSub.isPending;

  const activeBlocks = useMemo(
    () =>
      [...blocks]
        .filter((b) => b.active || b.id === subscription?.blockId)
        .sort((a, b) => a.name.localeCompare(b.name)),
    [blocks, subscription?.blockId],
  );
  const learnerOptions = useMemo(() => {
    const byPerson = new Map(
      (people.data?.items ?? []).map((p) => [p.id, p.preferredName ?? p.legalName]),
    );
    return (learners.data?.items ?? []).map((l) => ({
      value: l.id,
      label: byPerson.get(l.personId) ?? t("m61.patient.learner"),
    }));
  }, [learners.data, people.data, t]);

  const [learnerId, setLearnerId] = useState(subscription?.learnerId ?? "");
  const [blockId, setBlockId] = useState(subscription?.blockId ?? "");
  const [services, setServices] = useState<readonly MealService[]>(
    subscription?.services ?? ["breakfast", "lunch", "dinner"],
  );
  const [dietTags, setDietTags] = useState<readonly DietTag[]>(subscription?.dietTags ?? []);
  const [fromDate, setFromDate] = useState(subscription?.fromDate ?? today);
  const [toDate, setToDate] = useState(subscription?.toDate ?? today);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [submitError, setSubmitError] = useState<MessageKey | null>(null);

  const effectiveLearnerId = learnerId || learnerOptions[0]?.value || "";
  const effectiveBlockId = blockId || activeBlocks[0]?.id || "";

  function toggleService(value: MealService) {
    setServices((prev) =>
      prev.includes(value) ? prev.filter((item) => item !== value) : [...prev, value],
    );
    setFieldErrors((prev) => ({ ...prev, services: undefined }));
  }

  function toggleDiet(value: DietTag) {
    setDietTags((prev) =>
      prev.includes(value) ? prev.filter((item) => item !== value) : [...prev, value],
    );
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!online) {
      setSubmitError("m53.action.offline");
      return;
    }
    const errors: FieldErrors = {};
    if (!effectiveLearnerId) errors.learnerId = "m53.mess.form.learnerRequired";
    if (!effectiveBlockId) errors.blockId = "m53.mess.form.blockRequired";
    if (services.length === 0) errors.services = "m53.mess.form.servicesRequired";
    if (!fromDate) errors.fromDate = "m53.mess.form.fromDateRequired";
    if (!toDate || (fromDate && toDate < fromDate)) errors.toDate = "m53.mess.form.toDateInvalid";
    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      setSubmitError(null);
      return;
    }

    const parsed = MessSubscriptionInputSchema.safeParse({
      learnerId: effectiveLearnerId,
      blockId: effectiveBlockId,
      services,
      fromDate,
      toDate,
      dietTags,
    });
    if (!parsed.success) {
      setSubmitError("m53.action.invalid");
      return;
    }

    setFieldErrors({});
    setSubmitError(null);
    try {
      if (subscription) {
        await updateSub.mutateAsync({ subscriptionId: subscription.id, input: parsed.data });
        onClose();
        onSuccess("m53.mess.updated");
      } else {
        await addSub.mutateAsync(parsed.data);
        onClose();
        onSuccess("m53.mess.added");
      }
    } catch (err) {
      const paths = serverFieldPaths(err);
      const next: FieldErrors = {};
      if (paths.has("learnerId")) next.learnerId = "m53.mess.form.learnerRequired";
      if (paths.has("blockId")) next.blockId = "m53.mess.form.blockRequired";
      if (paths.has("services")) next.services = "m53.mess.form.servicesRequired";
      if (paths.has("fromDate")) next.fromDate = "m53.mess.form.fromDateRequired";
      if (paths.has("toDate")) next.toDate = "m53.mess.form.toDateInvalid";
      if (Object.keys(next).length > 0) {
        setFieldErrors(next);
        setSubmitError(null);
        return;
      }
      setSubmitError(m53ErrorKey(err, { conflictKey: "m53.mess.conflict" }));
    }
  }

  return (
    <form noValidate onSubmit={(event) => void handleSubmit(event)} className="space-y-3">
      <Select
        label={t("m53.mess.form.learner")}
        options={learnerOptions}
        value={effectiveLearnerId}
        required
        className="min-h-11"
        onChange={(e) => setLearnerId(e.target.value)}
        {...(fieldErrors.learnerId ? { error: t(fieldErrors.learnerId) } : {})}
      />
      <Select
        label={t("m53.mess.form.block")}
        options={activeBlocks.map((b) => ({ value: b.id, label: b.name }))}
        value={effectiveBlockId}
        required
        className="min-h-11"
        onChange={(e) => setBlockId(e.target.value)}
        {...(fieldErrors.blockId ? { error: t(fieldErrors.blockId) } : {})}
      />
      <fieldset className="space-y-2">
        <legend className="text-body-sm font-medium text-text-primary">
          {t("m53.mess.form.services")}
        </legend>
        <div className="flex flex-wrap gap-3">
          {MealServiceSchema.options.map((service) => (
            <label
              key={service}
              className="flex min-h-11 items-center gap-2 text-body-sm text-text-primary"
            >
              <input
                type="checkbox"
                checked={services.includes(service)}
                onChange={() => toggleService(service)}
              />
              <span>{t(`m53.mess.service.${camel(service)}`)}</span>
            </label>
          ))}
        </div>
        {fieldErrors.services && (
          <p role="alert" className="text-body-sm text-danger-text">
            {t(fieldErrors.services)}
          </p>
        )}
      </fieldset>
      <fieldset className="space-y-2">
        <legend className="text-body-sm font-medium text-text-primary">
          {t("m53.mess.form.dietTags")}
        </legend>
        <div className="flex flex-wrap gap-3">
          {DietTagSchema.options.map((tag) => (
            <label
              key={tag}
              className="flex min-h-11 items-center gap-2 text-body-sm text-text-primary"
            >
              <input
                type="checkbox"
                checked={dietTags.includes(tag)}
                onChange={() => toggleDiet(tag)}
              />
              <span>{t(`m53.mess.diet.${camel(tag)}`)}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <div className="grid gap-3 sm:grid-cols-2">
        <Input
          type="date"
          label={t("m53.mess.form.fromDate")}
          value={fromDate}
          required
          className="min-h-11"
          onChange={(e) => setFromDate(e.target.value)}
          {...(fieldErrors.fromDate ? { error: t(fieldErrors.fromDate) } : {})}
        />
        <Input
          type="date"
          label={t("m53.mess.form.toDate")}
          value={toDate}
          required
          className="min-h-11"
          onChange={(e) => setToDate(e.target.value)}
          {...(fieldErrors.toDate ? { error: t(fieldErrors.toDate) } : {})}
        />
      </div>
      {submitError && (
        <p role="alert" className="text-body-sm text-danger-text">
          {t(submitError)}
        </p>
      )}
      <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
        <Button variant="secondary" className="min-h-11" disabled={pending} onClick={onClose}>
          {t("common.cancel")}
        </Button>
        <Button type="submit" variant="primary" className="min-h-11" disabled={!online || pending}>
          {pending ? t("m53.action.saving") : t("m53.mess.form.save")}
        </Button>
      </div>
    </form>
  );
}

/** Online-only add / edit mess subscription dialog (`m53.hostel.manage`). */
export function MessDialog({
  subscription,
  blocks,
  onNotice,
}: {
  readonly subscription?: MessSubscription;
  readonly blocks: readonly HostelBlock[];
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const online = useOnline();
  const canManage = useM53Permission("m53.hostel.manage");
  const [open, setOpen] = useState(false);

  if (!canManage) return null;

  return (
    <Modal
      open={open}
      onOpenChange={setOpen}
      trigger={
        <Button
          type="button"
          variant={subscription ? "secondary" : "primary"}
          size={subscription ? "sm" : "md"}
          className="min-h-11"
          disabled={!online}
        >
          {t(subscription ? "m53.action.edit" : "m53.mess.add")}
        </Button>
      }
      title={t(subscription ? "m53.mess.editTitle" : "m53.mess.addTitle")}
    >
      {open && (
        <MessForm
          {...(subscription ? { subscription } : {})}
          blocks={blocks}
          onClose={() => setOpen(false)}
          onSuccess={onNotice}
        />
      )}
    </Modal>
  );
}
