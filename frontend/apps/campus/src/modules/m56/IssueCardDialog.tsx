import {
  CampusCardIssueInputSchema,
  CampusCardReplaceInputSchema,
  type CampusCard,
  type CardHolderKind,
} from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import {
  useCampusCards,
  useIssueCampusCard,
  useReplaceCampusCard,
  useWallets,
} from "@nexus/services";
import { Button, Input, Modal, Select } from "@nexus/ui-core";
import { useState, type FormEvent } from "react";
import { useOnline } from "../../app/RouteGuard";
import { usePatientName } from "../m61/usePatientName";
import { m56ErrorKey, serverFieldPaths, useM56Permission } from "./actionError";

type Field = "holderRefId" | "cardNumberLast4" | "expiresOn";
type FieldErrors = Partial<Record<Field, MessageKey>>;
type Holder = {
  readonly key: string;
  readonly holderKind: CardHolderKind;
  readonly holderRefId: string;
};
const FIELD_KEYS: Readonly<Record<Field, MessageKey>> = {
  holderRefId: "m56.card.issue.holderInvalid",
  cardNumberLast4: "m56.card.issue.last4Invalid",
  expiresOn: "m56.card.issue.expiryInvalid",
};
const mapPaths = (paths: Iterable<string>): FieldErrors => {
  const out: FieldErrors = {};
  for (const p of paths) if (p in FIELD_KEYS) out[p as Field] = FIELD_KEYS[p as Field];
  return out;
};

function HolderOption({ holder }: { readonly holder: Holder }) {
  return (
    <option value={holder.key}>{usePatientName(holder.holderKind, holder.holderRefId)}</option>
  );
}

export type IssueCardDialogProps =
  | { readonly mode: "issue"; readonly onNotice: (key: MessageKey) => void }
  | {
      readonly mode: "replace";
      readonly cardId: string;
      readonly onNotice: (key: MessageKey) => void;
    };

function IssueCardFormWithHolders({
  onNotice,
  onClose,
}: {
  readonly onNotice: (key: MessageKey) => void;
  readonly onClose: () => void;
}) {
  const wallets = useWallets();
  const cards = useCampusCards();
  const active = new Set(
    (cards.data?.items ?? [])
      .filter((c) => c.status === "active")
      .map((c) => `${c.holderKind}:${c.holderRefId}`),
  );
  const seen = new Set<string>();
  const holders: Holder[] = [];
  for (const w of wallets.data?.items ?? []) {
    const key = `${w.holderKind}:${w.holderRefId}`;
    if (!active.has(key) && !seen.has(key)) {
      seen.add(key);
      holders.push({ key, holderKind: w.holderKind, holderRefId: w.holderRefId });
    }
  }
  const ready = Boolean(wallets.data && cards.data);
  return (
    <CardForm
      mode="issue"
      holders={holders}
      noHolders={ready && holders.length === 0}
      onNotice={onNotice}
      onClose={onClose}
    />
  );
}

function CardForm(
  props: {
    readonly onNotice: (key: MessageKey) => void;
    readonly onClose: () => void;
  } & (
    | { readonly mode: "issue"; readonly holders: readonly Holder[]; readonly noHolders: boolean }
    | { readonly mode: "replace"; readonly cardId: string }
  ),
) {
  const t = useText();
  const online = useOnline();
  const isIssue = props.mode === "issue";
  const issueCard = useIssueCampusCard();
  const replaceCard = useReplaceCampusCard();
  const busy = issueCard.isPending || replaceCard.isPending;
  const [holderKey, setHolderKey] = useState("");
  const [last4, setLast4] = useState("");
  const [form, setForm] = useState<CampusCard["form"]>("physical");
  const [expiresOn, setExpiresOn] = useState("");
  const [errors, setErrors] = useState<FieldErrors>({});
  const [submitError, setSubmitError] = useState<MessageKey | null>(null);
  const holders = isIssue ? props.holders : [];
  const noHolders = isIssue ? props.noHolders : false;
  const selected = holders.find((h) => h.key === holderKey) ?? holders[0];

  const showIssues = (paths: Iterable<string>) => {
    const mapped = mapPaths(paths);
    setErrors(mapped);
    setSubmitError(Object.keys(mapped).length > 0 ? null : "m56.action.invalid");
  };

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!online) return setSubmitError("m56.action.offline");
    const expiry = expiresOn.trim() || null;
    const base = { cardNumberLast4: last4.trim(), form, expiresOn: expiry };
    if (isIssue && !selected) {
      setErrors({ holderRefId: "m56.card.issue.holderInvalid" });
      return;
    }
    if (expiry !== null && expiry <= new Date().toISOString().slice(0, 10)) {
      setErrors({ expiresOn: "m56.card.issue.expiryInvalid" });
      setSubmitError(null);
      return;
    }
    setErrors({});
    setSubmitError(null);
    try {
      if (isIssue) {
        const parsed = CampusCardIssueInputSchema.safeParse({
          ...base,
          holderKind: selected!.holderKind,
          holderRefId: selected!.holderRefId,
        });
        if (!parsed.success)
          return showIssues(parsed.error.issues.map((i) => String(i.path[0] ?? "")));
        await issueCard.mutateAsync(parsed.data);
      } else {
        const parsed = CampusCardReplaceInputSchema.safeParse(base);
        if (!parsed.success)
          return showIssues(parsed.error.issues.map((i) => String(i.path[0] ?? "")));
        await replaceCard.mutateAsync({ cardId: props.cardId, ...parsed.data });
      }
      props.onClose();
      props.onNotice(isIssue ? "m56.card.issued" : "m56.card.replaced");
    } catch (err) {
      const mapped = mapPaths(serverFieldPaths(err));
      if (Object.keys(mapped).length > 0) {
        setErrors(mapped);
        setSubmitError(null);
      } else {
        setSubmitError(m56ErrorKey(err));
      }
    }
  }

  return (
    <form noValidate onSubmit={(e) => void handleSubmit(e)} className="space-y-3">
      {isIssue &&
        (noHolders ? (
          <p className="text-body-sm text-text-secondary">{t("m56.card.issue.noHolders")}</p>
        ) : (
          <Select
            label={t("m56.card.field.holder")}
            options={[]}
            value={selected?.key ?? ""}
            required
            className="min-h-11"
            onChange={(e) => {
              setHolderKey(e.target.value);
              setErrors((p) => ({ ...p, holderRefId: undefined }));
              setSubmitError(null);
            }}
            {...(errors.holderRefId ? { error: t(errors.holderRefId) } : {})}
          >
            {holders.map((h) => (
              <HolderOption key={h.key} holder={h} />
            ))}
          </Select>
        ))}
      <Input
        type="text"
        inputMode="numeric"
        maxLength={4}
        required
        className="min-h-11"
        label={t("m56.card.field.last4")}
        value={last4}
        onChange={(e) => {
          setLast4(e.target.value);
          setErrors((p) => ({ ...p, cardNumberLast4: undefined }));
          setSubmitError(null);
        }}
        {...(errors.cardNumberLast4 ? { error: t(errors.cardNumberLast4) } : {})}
      />
      <Select
        label={t("m56.card.field.form")}
        className="min-h-11"
        value={form}
        onChange={(e) => setForm(e.target.value as CampusCard["form"])}
        options={[
          { value: "physical", label: t("m56.card.form.physical") },
          { value: "virtual", label: t("m56.card.form.virtual") },
        ]}
      />
      <Input
        type="date"
        className="min-h-11"
        label={t("m56.card.field.expiresOn")}
        value={expiresOn}
        onChange={(e) => {
          setExpiresOn(e.target.value);
          setErrors((p) => ({ ...p, expiresOn: undefined }));
          setSubmitError(null);
        }}
        {...(errors.expiresOn ? { error: t(errors.expiresOn) } : {})}
      />
      {!online && <p className="text-body-sm text-text-secondary">{t("m56.action.offline")}</p>}
      {submitError && (
        <p role="alert" className="text-body-sm text-danger-text">
          {t(submitError)}
        </p>
      )}
      <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
        <Button variant="secondary" className="min-h-11" disabled={busy} onClick={props.onClose}>
          {t("common.cancel")}
        </Button>
        <Button
          type="submit"
          variant="primary"
          className="min-h-11"
          disabled={!online || busy || noHolders}
        >
          {busy ? t("m56.action.saving") : t("m56.card.issue.submit")}
        </Button>
      </div>
    </form>
  );
}

/** Online-only modal to issue a campus card or replace a lost/blocked card (M56, last 4 digits only). */
export function IssueCardDialog(props: IssueCardDialogProps) {
  const t = useText();
  const online = useOnline();
  const canManage = useM56Permission("m56.wallet.manage");
  const [open, setOpen] = useState(false);
  if (!canManage) return null;
  const isIssue = props.mode === "issue";
  return (
    <>
      <Modal
        open={open}
        onOpenChange={setOpen}
        title={t(isIssue ? "m56.card.issue.title" : "m56.card.replace.title")}
        trigger={
          <Button
            variant={isIssue ? "primary" : "secondary"}
            className="min-h-11"
            disabled={!online}
          >
            {t(isIssue ? "m56.card.issue.open" : "m56.card.replace.open")}
          </Button>
        }
      >
        {open &&
          (isIssue ? (
            <IssueCardFormWithHolders onNotice={props.onNotice} onClose={() => setOpen(false)} />
          ) : (
            <CardForm
              mode="replace"
              cardId={props.cardId}
              onNotice={props.onNotice}
              onClose={() => setOpen(false)}
            />
          ))}
      </Modal>
      {isIssue && !online && (
        <p className="text-body-sm text-text-secondary">{t("m56.action.offline")}</p>
      )}
    </>
  );
}
