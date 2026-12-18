import {
  SpendingCategorySchema,
  SpendingLimitInputSchema,
  type SpendingCategory,
  type SpendingLimit,
  type Wallet,
} from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useSetSpendingLimit } from "@nexus/services";
import { Button, Checkbox, Input, Modal } from "@nexus/ui-core";
import { useState, type FormEvent } from "react";
import { useOnline } from "../../app/RouteGuard";
import { camel } from "../m38/SupportPlanList";
import {
  m56ErrorKey,
  minorToMajorInput,
  parseMajorUnits,
  serverFieldPaths,
  useM56Permission,
} from "./actionError";

type FieldName = "dailyLimit" | "weeklyLimit";
type FieldErrors = Partial<Record<FieldName, MessageKey>>;

function SpendingLimitForm({
  wallet,
  currentLimit,
  onClose,
  onSuccess,
}: {
  readonly wallet: Wallet;
  readonly currentLimit: SpendingLimit | null;
  readonly onClose: () => void;
  readonly onSuccess: () => void;
}) {
  const t = useText();
  const online = useOnline();
  const setLimit = useSetSpendingLimit();
  const [daily, setDaily] = useState(() =>
    minorToMajorInput(currentLimit?.dailyLimit ?? null, wallet.currency),
  );
  const [weekly, setWeekly] = useState(() =>
    minorToMajorInput(currentLimit?.weeklyLimit ?? null, wallet.currency),
  );
  const [blocked, setBlocked] = useState<ReadonlySet<SpendingCategory>>(
    () => new Set(currentLimit?.blockedCategories ?? []),
  );
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [submitError, setSubmitError] = useState<MessageKey | null>(null);

  const toggleCategory = (category: SpendingCategory, checked: boolean) => {
    setBlocked((prev) => {
      const next = new Set(prev);
      if (checked) next.add(category);
      else next.delete(category);
      return next;
    });
    setSubmitError(null);
  };

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!online) {
      setSubmitError("m56.action.offline");
      return;
    }

    const errors: FieldErrors = {};
    const dailyMinor = daily.trim() === "" ? null : parseMajorUnits(daily, wallet.currency);
    const weeklyMinor = weekly.trim() === "" ? null : parseMajorUnits(weekly, wallet.currency);
    if (daily.trim() !== "" && (dailyMinor === null || dailyMinor < 0)) {
      errors.dailyLimit = "m56.limit.edit.amountInvalid";
    }
    if (weekly.trim() !== "" && (weeklyMinor === null || weeklyMinor < 0)) {
      errors.weeklyLimit = "m56.limit.edit.amountInvalid";
    }
    if (
      errors.dailyLimit === undefined &&
      errors.weeklyLimit === undefined &&
      dailyMinor !== null &&
      weeklyMinor !== null &&
      weeklyMinor < dailyMinor
    ) {
      errors.weeklyLimit = "m56.limit.edit.weeklyBelowDaily";
    }
    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      setSubmitError(null);
      return;
    }

    const blockedCategories = SpendingCategorySchema.options.filter((cat) => blocked.has(cat));
    const parsed = SpendingLimitInputSchema.safeParse({
      dailyLimit: dailyMinor,
      weeklyLimit: weeklyMinor,
      blockedCategories,
    });
    if (!parsed.success) {
      const paths = new Set(parsed.error.issues.map((issue) => String(issue.path[0] ?? "")));
      const next: FieldErrors = {};
      if (paths.has("dailyLimit")) next.weeklyLimit = "m56.limit.edit.weeklyBelowDaily";
      if (paths.has("weeklyLimit")) next.weeklyLimit = "m56.limit.edit.amountInvalid";
      setFieldErrors(next);
      setSubmitError(Object.keys(next).length > 0 ? null : "m56.action.invalid");
      return;
    }

    setFieldErrors({});
    setSubmitError(null);
    try {
      await setLimit.mutateAsync({ walletId: wallet.id, input: parsed.data });
      onClose();
      onSuccess();
    } catch (err) {
      const paths = serverFieldPaths(err);
      const next: FieldErrors = {};
      if (paths.has("dailyLimit")) next.dailyLimit = "m56.limit.edit.amountInvalid";
      if (paths.has("weeklyLimit")) next.weeklyLimit = "m56.limit.edit.amountInvalid";
      if (Object.keys(next).length > 0) {
        setFieldErrors(next);
        setSubmitError(null);
      } else {
        setSubmitError(m56ErrorKey(err));
      }
    }
  }

  return (
    <form noValidate onSubmit={(event) => void handleSubmit(event)} className="space-y-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Input
          type="text"
          inputMode="decimal"
          label={t("m56.limit.edit.daily", { currency: wallet.currency })}
          description={t("m56.limit.edit.emptyHint")}
          value={daily}
          className="min-h-11"
          onChange={(event) => {
            setDaily(event.target.value);
            setFieldErrors((prev) => ({ ...prev, dailyLimit: undefined, weeklyLimit: undefined }));
            setSubmitError(null);
          }}
          {...(fieldErrors.dailyLimit ? { error: t(fieldErrors.dailyLimit) } : {})}
        />
        <Input
          type="text"
          inputMode="decimal"
          label={t("m56.limit.edit.weekly", { currency: wallet.currency })}
          description={t("m56.limit.edit.emptyHint")}
          value={weekly}
          className="min-h-11"
          onChange={(event) => {
            setWeekly(event.target.value);
            setFieldErrors((prev) => ({ ...prev, weeklyLimit: undefined }));
            setSubmitError(null);
          }}
          {...(fieldErrors.weeklyLimit ? { error: t(fieldErrors.weeklyLimit) } : {})}
        />
      </div>
      <fieldset className="space-y-2">
        <legend className="text-body-sm font-medium text-text-primary">
          {t("m56.limit.edit.blockedLegend")}
        </legend>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {SpendingCategorySchema.options.map((category) => (
            <Checkbox
              key={category}
              label={t(`m56.limit.category.${camel(category)}`)}
              checked={blocked.has(category)}
              onCheckedChange={(state) => toggleCategory(category, state === true)}
              containerClassName="min-h-11 items-center"
            />
          ))}
        </div>
      </fieldset>
      {!online && <p className="text-body-sm text-text-secondary">{t("m56.action.offline")}</p>}
      {submitError && (
        <p role="alert" className="text-body-sm text-danger-text">
          {t(submitError)}
        </p>
      )}
      <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
        <Button
          variant="secondary"
          className="min-h-11"
          disabled={setLimit.isPending}
          onClick={onClose}
        >
          {t("common.cancel")}
        </Button>
        <Button
          type="submit"
          variant="primary"
          className="min-h-11"
          disabled={!online || setLimit.isPending}
        >
          {setLimit.isPending ? t("m56.action.saving") : t("m56.limit.edit.submit")}
        </Button>
      </div>
    </form>
  );
}

/** Online-only spending limits modal (`m56.limit.set` on a learner wallet only). */
export function SpendingLimitDialog({
  wallet,
  currentLimit,
  onNotice,
}: {
  readonly wallet: Wallet;
  readonly currentLimit: SpendingLimit | null;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const online = useOnline();
  const canSetLimit = useM56Permission("m56.limit.set");
  const [open, setOpen] = useState(false);

  if (!canSetLimit || wallet.holderKind !== "learner") return null;

  return (
    <Modal
      open={open}
      onOpenChange={setOpen}
      trigger={
        <Button variant="secondary" className="min-h-11" disabled={!online}>
          {t("m56.limit.edit.open")}
        </Button>
      }
      title={t("m56.limit.edit.title")}
      description={t("m56.limit.edit.description")}
    >
      {open && (
        <SpendingLimitForm
          wallet={wallet}
          currentLimit={currentLimit}
          onClose={() => setOpen(false)}
          onSuccess={() => onNotice("m56.limit.saved")}
        />
      )}
    </Modal>
  );
}
