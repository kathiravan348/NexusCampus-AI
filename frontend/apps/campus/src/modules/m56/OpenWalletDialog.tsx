import {
  WalletBulkOpenInputSchema,
  WalletOpenInputSchema,
  type CardHolderKind,
} from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import {
  ApiRequestError,
  useBulkOpenWallets,
  useLearnersByIds,
  useOpenWallet,
  useStaffEmployments,
  useWallets,
} from "@nexus/services";
import { Button, Input, Modal, Select } from "@nexus/ui-core";
import { useMemo, useState, type FormEvent } from "react";
import { useOnline } from "../../app/RouteGuard";
import { useM49StaffName } from "../m49/StaffPicker";
import { m56ErrorKey, useM56Permission } from "./actionError";
import { LearnerChecks } from "../../app/PeopleChecks";

export interface OpenWalletNotice {
  readonly opened: number;
  readonly skipped: number;
}

const MAX_BULK = 200;

function errorKeyForOpen(err: unknown): MessageKey {
  if (typeof navigator !== "undefined" && navigator.onLine === false) return "m56.action.offline";
  if (err instanceof ApiRequestError) {
    if (err.status === 422) return "m56.wallet.open.invalid";
    if (err.status === 409) return "m56.action.conflict";
  }
  return m56ErrorKey(err);
}

function OpenWalletForm({
  onClose,
  onSuccess,
}: {
  readonly onClose: () => void;
  readonly onSuccess: (notice: OpenWalletNotice) => void;
}) {
  const t = useText();
  const online = useOnline();
  const recent = useWallets({ page: 1, pageSize: 25 });
  const employments = useStaffEmployments();
  const staffName = useM49StaffName();
  const openOne = useOpenWallet();
  const openBulk = useBulkOpenWallets();
  const busy = openOne.isPending || openBulk.isPending;

  const [kind, setKind] = useState<CardHolderKind>("learner");
  const [currencyInput, setCurrencyInput] = useState("");
  const [selectedIds, setSelectedIds] = useState<readonly string[]>([]);
  const [learnerIds, setLearnerIds] = useState<string[]>([]);
  const { byId: chosenLearners } = useLearnersByIds(learnerIds);
  const [submitError, setSubmitError] = useState<MessageKey | null>(null);

  const staffAvailable = Boolean(employments.data);
  const effectiveKind: CardHolderKind = kind === "staff" && staffAvailable ? "staff" : "learner";
  // Leaves out who has a wallet already. In a very long list some stay; the server skips those.
  const wallets = useWallets({ holderKind: effectiveKind });

  const currencies = useMemo(() => {
    const seen = new Set<string>();
    const list: string[] = [];
    for (const w of [...(recent.data?.items ?? []), ...(wallets.data?.items ?? [])]) {
      if (!seen.has(w.currency)) {
        seen.add(w.currency);
        list.push(w.currency);
      }
    }
    return list;
  }, [recent.data, wallets.data]);

  const activeCurrency =
    currencies.length > 0
      ? currencies.includes(currencyInput)
        ? currencyInput
        : currencies[0]!
      : currencyInput.trim().toUpperCase();

  const existingHolders = useMemo(() => {
    const set = new Set<string>();
    for (const w of wallets.data?.items ?? []) {
      if (w.holderKind === effectiveKind && w.currency === activeCurrency) {
        set.add(w.holderRefId);
      }
    }
    return set;
  }, [wallets.data, effectiveKind, activeCurrency]);

  const candidates = useMemo(() => {
    const seen = new Set<string>();
    const out: { value: string; label: string }[] = [];
    (employments.data?.items ?? []).forEach((emp, index) => {
      if (emp.status === "left" || seen.has(emp.staffProfileId)) return;
      if (existingHolders.has(emp.staffProfileId)) return;
      seen.add(emp.staffProfileId);
      out.push({ value: emp.staffProfileId, label: staffName(emp.staffProfileId, index) });
    });
    return out;
  }, [employments.data, existingHolders, staffName]);

  const holderIds =
    effectiveKind === "staff"
      ? selectedIds
      : learnerIds.flatMap((id) => chosenLearners.get(id)?.roleProfileId ?? []);
  const nobody =
    effectiveKind === "staff"
      ? selectedIds.length === 0
      : holderIds.length < Math.max(1, learnerIds.length);
  const clearChosen = () => {
    setSelectedIds([]);
    setLearnerIds([]);
    setSubmitError(null);
  };
  const selectedSet = new Set(selectedIds);
  const toggleId = (id: string) => {
    setSubmitError(null);
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!online) return setSubmitError("m56.action.offline");
    if (nobody) return;
    if (holderIds.length > MAX_BULK) return setSubmitError("m56.wallet.open.tooMany");
    setSubmitError(null);
    try {
      if (holderIds.length === 1) {
        const parsed = WalletOpenInputSchema.safeParse({
          holderKind: effectiveKind,
          holderRefId: holderIds[0],
          currency: activeCurrency,
          lowBalanceAlert: null,
        });
        if (!parsed.success) return setSubmitError("m56.action.invalid");
        await openOne.mutateAsync(parsed.data);
        onClose();
        onSuccess({ opened: 1, skipped: 0 });
      } else {
        const parsed = WalletBulkOpenInputSchema.safeParse({
          holderKind: effectiveKind,
          currency: activeCurrency,
          holderRefIds: holderIds,
        });
        if (!parsed.success) return setSubmitError("m56.action.invalid");
        const result = await openBulk.mutateAsync(parsed.data);
        onClose();
        onSuccess({
          opened: result.opened.length,
          skipped: result.skippedHolderRefIds.length,
        });
      }
    } catch (err) {
      setSubmitError(errorKeyForOpen(err));
    }
  }

  const kindOptions = [
    { value: "learner", label: t("m56.wallet.open.kindLearner") },
    ...(staffAvailable ? [{ value: "staff", label: t("m56.wallet.open.kindStaff") }] : []),
  ];

  return (
    <form noValidate onSubmit={(event) => void handleSubmit(event)} className="space-y-3">
      <Select
        label={t("m56.wallet.open.kind")}
        options={kindOptions}
        value={effectiveKind}
        className="min-h-11"
        onChange={(event) => {
          setKind(event.target.value as CardHolderKind);
          clearChosen();
        }}
      />
      {currencies.length > 0 ? (
        <Select
          label={t("m56.wallet.open.currency")}
          options={currencies.map((code) => ({ value: code, label: code }))}
          value={activeCurrency}
          className="min-h-11"
          onChange={(event) => {
            setCurrencyInput(event.target.value);
            clearChosen();
          }}
        />
      ) : (
        <Input
          type="text"
          maxLength={3}
          required
          className="min-h-11"
          label={t("m56.wallet.open.currency")}
          value={currencyInput}
          onChange={(event) => {
            setCurrencyInput(event.target.value.toUpperCase());
            clearChosen();
          }}
        />
      )}
      {effectiveKind === "learner" ? (
        <LearnerChecks
          legend={t("m56.wallet.open.kindLearner")}
          value={learnerIds}
          max={MAX_BULK}
          empty={t("m56.wallet.open.nobody")}
          accept={(learner) => !existingHolders.has(learner.roleProfileId)}
          onChange={(ids) => {
            setLearnerIds(ids);
            setSubmitError(null);
          }}
        />
      ) : candidates.length === 0 ? (
        <p className="text-body-sm text-text-secondary">{t("m56.wallet.open.nobody")}</p>
      ) : (
        <fieldset className="max-h-60 space-y-1 overflow-y-auto rounded-md border border-border-default p-2">
          <legend className="px-1 text-body-sm font-medium text-text-primary">
            {t("m56.wallet.open.people")}
          </legend>
          {candidates.map((person) => (
            <label
              key={person.value}
              className="flex min-h-11 cursor-pointer items-center gap-2 rounded-md px-2 text-body-sm text-text-primary"
            >
              <input
                type="checkbox"
                checked={selectedSet.has(person.value)}
                onChange={() => toggleId(person.value)}
                className="h-4 w-4 accent-brand-primary"
              />
              <span>{person.label}</span>
            </label>
          ))}
        </fieldset>
      )}
      {!online && <p className="text-body-sm text-text-secondary">{t("m56.action.offline")}</p>}
      {submitError && (
        <p role="alert" className="text-body-sm text-danger-text">
          {t(submitError)}
        </p>
      )}
      <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
        <Button variant="secondary" className="min-h-11" disabled={busy} onClick={onClose}>
          {t("common.cancel")}
        </Button>
        <Button
          type="submit"
          variant="primary"
          className="min-h-11"
          disabled={!online || busy || nobody}
        >
          {busy ? t("m56.action.saving") : t("m56.wallet.open.submit")}
        </Button>
      </div>
    </form>
  );
}

/** Online-only modal for opening one wallet or wallets in bulk (M56, `m56.wallet.manage`). */
export function OpenWalletDialog({
  onNotice,
}: {
  readonly onNotice: (notice: OpenWalletNotice) => void;
}) {
  const t = useText();
  const online = useOnline();
  const canManage = useM56Permission("m56.wallet.manage");
  const [open, setOpen] = useState(false);

  if (!canManage) return null;

  return (
    <div className="flex flex-col items-end gap-1">
      <Modal
        open={open}
        onOpenChange={setOpen}
        title={t("m56.wallet.open.title")}
        trigger={
          <Button variant="primary" className="min-h-11" disabled={!online}>
            {t("m56.wallet.open.open")}
          </Button>
        }
      >
        {open && <OpenWalletForm onClose={() => setOpen(false)} onSuccess={onNotice} />}
      </Modal>
      {!online && <p className="text-body-sm text-text-secondary">{t("m56.action.offline")}</p>}
    </div>
  );
}
