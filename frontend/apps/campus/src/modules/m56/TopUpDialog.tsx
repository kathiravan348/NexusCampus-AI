import { TopUpInputSchema, type Wallet } from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useTopUpWallet } from "@nexus/services";
import { Button, Input, Modal, Select } from "@nexus/ui-core";
import { useState, type FormEvent } from "react";
import { useOnline } from "../../app/RouteGuard";
import { m56ErrorKey, parseMajorUnits, serverFieldPaths, useM56Permission } from "./actionError";

const TOP_UP_PROVIDERS = [
  { value: "demo-pay", labelKey: "m56.topUp.providerOption.demoPay" },
  { value: "card-gateway", labelKey: "m56.topUp.providerOption.cardGateway" },
  { value: "bank-transfer", labelKey: "m56.topUp.providerOption.bankTransfer" },
  { value: "upi", labelKey: "m56.topUp.providerOption.upi" },
] as const;

type FieldName = "amount" | "provider" | "providerReference";
type FieldErrors = Partial<Record<FieldName, MessageKey>>;

const FIELD_KEYS: Readonly<Record<FieldName, MessageKey>> = {
  amount: "m56.topUp.amountInvalid",
  provider: "m56.topUp.providerRequired",
  providerReference: "m56.topUp.referenceRequired",
};

function mapIssues(paths: Iterable<string>): FieldErrors {
  const next: FieldErrors = {};
  for (const path of paths) {
    if (path in FIELD_KEYS) next[path as FieldName] = FIELD_KEYS[path as FieldName];
  }
  return next;
}

function TopUpForm({
  wallet,
  onClose,
  onSuccess,
}: {
  readonly wallet: Wallet;
  readonly onClose: () => void;
  readonly onSuccess: () => void;
}) {
  const t = useText();
  const online = useOnline();
  const topUp = useTopUpWallet();
  const [amount, setAmount] = useState("");
  const [provider, setProvider] = useState<string>(TOP_UP_PROVIDERS[0].value);
  const [providerReference, setProviderReference] = useState("");
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [submitError, setSubmitError] = useState<MessageKey | null>(null);

  const providerOptions = TOP_UP_PROVIDERS.map((item) => ({
    value: item.value,
    label: t(item.labelKey),
  }));

  const clear = (field: FieldName) => {
    setFieldErrors((prev) => ({ ...prev, [field]: undefined }));
    setSubmitError(null);
  };

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!online) {
      setSubmitError("m56.action.offline");
      return;
    }

    const minor = parseMajorUnits(amount, wallet.currency);
    const errors: FieldErrors = {};
    if (minor === null || minor < 1) errors.amount = "m56.topUp.amountInvalid";
    if (!provider.trim()) errors.provider = "m56.topUp.providerRequired";
    if (!providerReference.trim()) errors.providerReference = "m56.topUp.referenceRequired";
    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      setSubmitError(null);
      return;
    }

    const parsed = TopUpInputSchema.safeParse({
      amount: minor,
      currency: wallet.currency,
      provider: provider.trim(),
      providerReference: providerReference.trim(),
    });
    if (!parsed.success) {
      const mapped = mapIssues(parsed.error.issues.map((issue) => String(issue.path[0] ?? "")));
      setFieldErrors(mapped);
      setSubmitError(Object.keys(mapped).length > 0 ? null : "m56.action.invalid");
      return;
    }

    setFieldErrors({});
    setSubmitError(null);
    try {
      await topUp.mutateAsync({ walletId: wallet.id, input: parsed.data });
      onClose();
      onSuccess();
    } catch (err) {
      const mapped = mapIssues(serverFieldPaths(err));
      if (Object.keys(mapped).length > 0) {
        setFieldErrors(mapped);
        setSubmitError(null);
      } else {
        setSubmitError(m56ErrorKey(err));
      }
    }
  }

  return (
    <form noValidate onSubmit={(event) => void handleSubmit(event)} className="space-y-3">
      <Input
        type="text"
        inputMode="decimal"
        label={t("m56.topUp.amount", { currency: wallet.currency })}
        description={t("m56.topUp.amountHint")}
        value={amount}
        required
        className="min-h-11"
        onChange={(event) => {
          setAmount(event.target.value);
          clear("amount");
        }}
        {...(fieldErrors.amount ? { error: t(fieldErrors.amount) } : {})}
      />
      <Select
        label={t("m56.topUp.providerLabel")}
        options={providerOptions}
        value={provider}
        required
        className="min-h-11"
        onChange={(event) => {
          setProvider(event.target.value);
          clear("provider");
        }}
        {...(fieldErrors.provider ? { error: t(fieldErrors.provider) } : {})}
      />
      <Input
        type="text"
        label={t("m56.topUp.reference")}
        description={t("m56.topUp.referenceHint")}
        value={providerReference}
        required
        maxLength={100}
        className="min-h-11"
        onChange={(event) => {
          setProviderReference(event.target.value);
          clear("providerReference");
        }}
        {...(fieldErrors.providerReference ? { error: t(fieldErrors.providerReference) } : {})}
      />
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
          disabled={topUp.isPending}
          onClick={onClose}
        >
          {t("common.cancel")}
        </Button>
        <Button
          type="submit"
          variant="primary"
          className="min-h-11"
          disabled={!online || topUp.isPending}
        >
          {topUp.isPending ? t("m56.action.saving") : t("m56.topUp.submit")}
        </Button>
      </div>
    </form>
  );
}

/** Online-only wallet top-up modal (`m56.wallet.topup`). Never echoes amount or reference in notices. */
export function TopUpDialog({
  wallet,
  onNotice,
}: {
  readonly wallet: Wallet;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const online = useOnline();
  const canTopUp = useM56Permission("m56.wallet.topup");
  const [open, setOpen] = useState(false);

  if (!canTopUp) return null;

  return (
    <Modal
      open={open}
      onOpenChange={setOpen}
      trigger={
        <Button
          variant="primary"
          className="min-h-11"
          disabled={!online || wallet.status !== "active"}
        >
          {t("m56.topUp.open")}
        </Button>
      }
      title={t("m56.topUp.title")}
      description={t("m56.topUp.description")}
    >
      {open && (
        <TopUpForm
          wallet={wallet}
          onClose={() => setOpen(false)}
          onSuccess={() => onNotice("m56.topUp.succeeded")}
        />
      )}
    </Modal>
  );
}
