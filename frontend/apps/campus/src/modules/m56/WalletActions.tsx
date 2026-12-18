import { WalletEntryInputSchema, type Wallet, type WalletEntry } from "@nexus/contracts";
import {
  formatDateTime,
  formatMoney,
  isPseudoLocale,
  SOURCE_LOCALE,
  useText,
  type MessageKey,
} from "@nexus/i18n";
import { useAddWalletEntry, useSetWalletStatus } from "@nexus/services";
import { Button, Input, Modal, Select } from "@nexus/ui-core";
import { useMemo, useState, type FormEvent } from "react";
import { useOnline } from "../../app/RouteGuard";
import { useRuntime } from "../../app/TenantRuntime";
import { camel } from "../m38/SupportPlanList";
import {
  m56ErrorKey,
  mapEntryPaths,
  parseMajorUnits,
  reversibleEntriesOf,
  serverFieldPaths,
  useM56Permission,
  type EntryFieldErrors,
  type ManualEntryKind,
} from "./actionError";

const MANUAL_KINDS: readonly ManualEntryKind[] = ["adjustment", "refund", "reversal"];

function AddEntryForm({
  wallet,
  entries,
  onClose,
  onSuccess,
}: {
  readonly wallet: Wallet;
  readonly entries: readonly WalletEntry[];
  readonly onClose: () => void;
  readonly onSuccess: () => void;
}) {
  const t = useText();
  const online = useOnline();
  const { locale, timeZone } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const addEntry = useAddWalletEntry();

  const [kind, setKind] = useState<ManualEntryKind>("refund");
  const [amount, setAmount] = useState("");
  const [reversesEntryId, setReversesEntryId] = useState("");
  const [fieldErrors, setFieldErrors] = useState<EntryFieldErrors>({});
  const [submitError, setSubmitError] = useState<MessageKey | null>(null);

  const reversibleEntries = useMemo(() => reversibleEntriesOf(entries), [entries]);
  const kindOptions = MANUAL_KINDS.map((value) => ({
    value,
    label: t(`m56.entry.kind.${camel(value)}`),
  }));
  const reversalOptions = reversibleEntries.map((entry) => {
    const abs = formatMoney(Math.abs(entry.amount), entry.currency, safeLocale);
    const signed = t(entry.amount > 0 ? "m56.entry.credit" : "m56.entry.debit", { amount: abs });
    return {
      value: entry.id,
      label: t("m56.entry.add.reversalOption", {
        kind: t(`m56.entry.kind.${camel(entry.kind)}`),
        amount: signed,
        at: formatDateTime(entry.at, { locale: safeLocale, timeZone }),
      }),
    };
  });

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!online) return setSubmitError("m56.action.offline");

    const errors: EntryFieldErrors = {};
    let minor: number | null = null;
    let targetId: string | null = null;

    if (kind === "reversal") {
      const target = reversibleEntries.find((entry) => entry.id === reversesEntryId);
      if (!target) errors.reversesEntryId = "m56.entry.add.reversesRequired";
      else {
        targetId = target.id;
        minor = -target.amount;
      }
    } else if (kind === "refund") {
      minor = parseMajorUnits(amount, wallet.currency, { allowNegative: false });
      if (minor === null || minor <= 0) errors.amount = "m56.entry.add.refundPositive";
    } else {
      minor = parseMajorUnits(amount, wallet.currency, { allowNegative: true });
      if (minor === null || minor === 0) errors.amount = "m56.entry.add.amountInvalid";
    }

    if (Object.keys(errors).length > 0) return (setFieldErrors(errors), setSubmitError(null));

    const parsed = WalletEntryInputSchema.safeParse({
      kind,
      amount: minor,
      reversesEntryId: targetId,
    });
    if (!parsed.success) {
      const next = mapEntryPaths(
        new Set(parsed.error.issues.map((i) => String(i.path[0] ?? ""))),
        kind,
      );
      setFieldErrors(next);
      setSubmitError(Object.keys(next).length > 0 ? null : "m56.action.invalid");
      return;
    }

    setFieldErrors({});
    setSubmitError(null);
    try {
      await addEntry.mutateAsync({ walletId: wallet.id, input: parsed.data });
      onClose();
      onSuccess();
    } catch (err) {
      const next = mapEntryPaths(serverFieldPaths(err), kind);
      if (Object.keys(next).length > 0) return (setFieldErrors(next), setSubmitError(null));
      setSubmitError(m56ErrorKey(err));
    }
  }

  return (
    <form noValidate onSubmit={(event) => void handleSubmit(event)} className="space-y-3">
      <Select
        label={t("m56.entry.add.kind")}
        options={kindOptions}
        value={kind}
        className="min-h-11"
        onChange={(event) => {
          setKind(event.target.value as ManualEntryKind);
          setFieldErrors({});
          setSubmitError(null);
        }}
      />
      {kind === "reversal" ? (
        reversibleEntries.length === 0 ? (
          <p className="text-body-sm text-text-secondary">{t("m56.entry.add.noReversible")}</p>
        ) : (
          <Select
            label={t("m56.entry.add.reversesEntry")}
            placeholder={t("m56.entry.add.reversesPlaceholder")}
            options={reversalOptions}
            value={reversesEntryId}
            required
            className="min-h-11"
            onChange={(event) => {
              setReversesEntryId(event.target.value);
              setFieldErrors((prev) => ({ ...prev, reversesEntryId: undefined }));
              setSubmitError(null);
            }}
            {...(fieldErrors.reversesEntryId ? { error: t(fieldErrors.reversesEntryId) } : {})}
          />
        )
      ) : (
        <Input
          type="text"
          inputMode="decimal"
          label={t("m56.entry.add.amount", { currency: wallet.currency })}
          description={t(
            kind === "refund" ? "m56.entry.add.refundHint" : "m56.entry.add.adjustmentHint",
          )}
          value={amount}
          required
          className="min-h-11"
          onChange={(event) => {
            setAmount(event.target.value);
            setFieldErrors((prev) => ({ ...prev, amount: undefined }));
            setSubmitError(null);
          }}
          {...(fieldErrors.amount ? { error: t(fieldErrors.amount) } : {})}
        />
      )}
      <FormAlerts online={online} error={submitError} />
      <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
        <Button
          variant="secondary"
          className="min-h-11"
          disabled={addEntry.isPending}
          onClick={onClose}
        >
          {t("common.cancel")}
        </Button>
        <Button
          type="submit"
          variant="primary"
          className="min-h-11"
          disabled={
            !online || addEntry.isPending || (kind === "reversal" && reversibleEntries.length === 0)
          }
        >
          {addEntry.isPending ? t("m56.action.saving") : t("m56.entry.add.submit")}
        </Button>
      </div>
    </form>
  );
}

function FormAlerts({
  online,
  error,
}: {
  readonly online: boolean;
  readonly error: MessageKey | null;
}) {
  const t = useText();
  return (
    <>
      {!online && <p className="text-body-sm text-text-secondary">{t("m56.action.offline")}</p>}
      {error && (
        <p role="alert" className="text-body-sm text-danger-text">
          {t(error)}
        </p>
      )}
    </>
  );
}

/** Online-only manager controls on an opened wallet (`m56.wallet.manage`): freeze/unfreeze and ledger entries. */
export function WalletActions({
  wallet,
  entries,
  onNotice,
}: {
  readonly wallet: Wallet;
  readonly entries: readonly WalletEntry[];
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const online = useOnline();
  const canManage = useM56Permission("m56.wallet.manage");
  const setStatus = useSetWalletStatus();
  const [dialog, setDialog] = useState<"status" | "entry" | null>(null);
  const [statusError, setStatusError] = useState<MessageKey | null>(null);

  if (!canManage) return null;

  const isFrozen = wallet.status === "frozen";

  async function confirmStatus() {
    if (!online) return setStatusError("m56.action.offline");
    setStatusError(null);
    try {
      await setStatus.mutateAsync({
        walletId: wallet.id,
        input: { status: isFrozen ? "active" : "frozen" },
      });
      setDialog(null);
      onNotice(isFrozen ? "m56.wallet.unfrozen" : "m56.wallet.frozen");
    } catch (err) {
      setStatusError(m56ErrorKey(err));
    }
  }

  return (
    <>
      {wallet.status !== "closed" && (
        <Modal
          open={dialog === "status"}
          onOpenChange={(open) => {
            setDialog(open ? "status" : null);
            if (!open) setStatusError(null);
          }}
          trigger={
            <Button
              variant="secondary"
              className="min-h-11"
              disabled={!online || setStatus.isPending}
            >
              {t(isFrozen ? "m56.wallet.unfreeze.open" : "m56.wallet.freeze.open")}
            </Button>
          }
          title={t(isFrozen ? "m56.wallet.unfreeze.title" : "m56.wallet.freeze.title")}
          description={t(isFrozen ? "m56.wallet.unfreeze.confirm" : "m56.wallet.freeze.confirm")}
        >
          {dialog === "status" && (
            <div className="space-y-4">
              <FormAlerts online={online} error={statusError} />
              <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
                <Button
                  variant="secondary"
                  className="min-h-11"
                  disabled={setStatus.isPending}
                  onClick={() => setDialog(null)}
                >
                  {t("common.cancel")}
                </Button>
                <Button
                  type="button"
                  variant={isFrozen ? "primary" : "danger"}
                  className="min-h-11"
                  disabled={!online || setStatus.isPending}
                  onClick={() => void confirmStatus()}
                >
                  {setStatus.isPending
                    ? t("m56.action.saving")
                    : t(isFrozen ? "m56.wallet.unfreeze.submit" : "m56.wallet.freeze.submit")}
                </Button>
              </div>
            </div>
          )}
        </Modal>
      )}
      <Modal
        open={dialog === "entry"}
        onOpenChange={(open) => setDialog(open ? "entry" : null)}
        trigger={
          <Button variant="secondary" className="min-h-11" disabled={!online}>
            {t("m56.entry.add.open")}
          </Button>
        }
        title={t("m56.entry.add.title")}
        description={t("m56.entry.add.description")}
      >
        {dialog === "entry" && (
          <AddEntryForm
            wallet={wallet}
            entries={entries}
            onClose={() => setDialog(null)}
            onSuccess={() => onNotice("m56.entry.added")}
          />
        )}
      </Modal>
    </>
  );
}
