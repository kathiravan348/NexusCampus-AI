import {
  AccessDeniedReasonSchema,
  AccessTapInputSchema,
  AccessTapSchema,
  type AccessDeniedReason,
  type AccessTap,
  type CampusCard,
} from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useRecordAccessTap, useThisDeviceId, useCampusCards } from "@nexus/services";
import { Button, Input, Modal, Select } from "@nexus/ui-core";
import { useState, type FormEvent } from "react";
import { camel } from "../m38/SupportPlanList";
import { CardDigitsInput, NamedCardOption, useCardDigits } from "./CardDigits";
import { m56ErrorKey, serverFieldPaths, useM56Permission } from "./actionError";

type TapResult = AccessTap["result"];
type FieldName = "cardId" | "readerId" | "deniedReason";
type FieldErrors = Partial<Record<FieldName, MessageKey>>;

function AccessTapFields({
  cards,
  deviceId,
  recordTap,
  onClose,
  onNotice,
}: {
  readonly cards: readonly CampusCard[];
  readonly deviceId: string;
  readonly recordTap: ReturnType<typeof useRecordAccessTap>;
  readonly onClose: () => void;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const [chosenCard, setCardId] = useState<string | null>(null);
  const search = useCardDigits(cards);
  // Nobody is chosen beforehand, so that no tap is recorded for a stranger.
  const cardId = chosenCard ?? search.only?.id ?? "";
  const [readerId, setReaderId] = useState("");
  const [result, setResult] = useState<TapResult>("granted");
  const [deniedReason, setDeniedReason] = useState<AccessDeniedReason>("card_blocked");
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [submitError, setSubmitError] = useState<MessageKey | null>(null);

  const cardOptions = search.named
    ? []
    : search.cards.map((item) => ({
        value: item.id,
        label: t("m56.card.ending", { last4: item.cardNumberLast4 }),
      }));

  const resultOptions = AccessTapSchema.shape.result.options.map((value) => ({
    value,
    label: t(`m56.tap.result.${camel(value)}`),
  }));

  const deniedOptions = AccessDeniedReasonSchema.options.map((value) => ({
    value,
    label: t(`m56.tap.deniedReason.${camel(value)}`),
  }));

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const errors: FieldErrors = {};
    if (!cardId) errors.cardId = "m56.tap.record.cardRequired";
    if (!readerId.trim()) errors.readerId = "m56.tap.record.readerRequired";
    if (result === "denied" && !deniedReason) {
      errors.deniedReason = "m56.tap.record.deniedReasonRequired";
    }
    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      setSubmitError(null);
      return;
    }

    const parsed = AccessTapInputSchema.safeParse({
      cardId,
      readerId: readerId.trim(),
      at: new Date().toISOString(),
      result,
      deniedReason: result === "denied" ? deniedReason : null,
      clientId: globalThis.crypto.randomUUID(),
      deviceId,
    });
    if (!parsed.success) {
      const paths = new Set(parsed.error.issues.map((issue) => String(issue.path[0] ?? "")));
      const next: FieldErrors = {};
      if (paths.has("cardId")) next.cardId = "m56.tap.record.cardRequired";
      if (paths.has("readerId")) next.readerId = "m56.tap.record.readerRequired";
      if (paths.has("deniedReason")) next.deniedReason = "m56.tap.record.deniedReasonRequired";
      setFieldErrors(next);
      setSubmitError(Object.keys(next).length > 0 ? null : "m56.action.invalid");
      return;
    }

    setFieldErrors({});
    setSubmitError(null);
    try {
      const outcome = await recordTap.mutateAsync(parsed.data);
      onClose();
      onNotice(outcome.queued ? "m56.tap.queued" : "m56.tap.recorded");
    } catch (err) {
      const paths = serverFieldPaths(err);
      const next: FieldErrors = {};
      if (paths.has("cardId")) next.cardId = "m56.tap.record.cardRequired";
      if (paths.has("readerId")) next.readerId = "m56.tap.record.readerRequired";
      if (paths.has("deniedReason")) next.deniedReason = "m56.tap.record.deniedReasonRequired";
      if (Object.keys(next).length > 0) {
        setFieldErrors(next);
        setSubmitError(null);
      } else {
        setSubmitError(m56ErrorKey(err, { allowOffline: true }));
      }
    }
  }

  return (
    <form noValidate onSubmit={(event) => void handleSubmit(event)} className="space-y-3">
      <CardDigitsInput search={search} onChange={() => setCardId(null)} />
      <Select
        label={t("m56.tap.record.card")}
        placeholder={t("m56.tap.record.cardPlaceholder")}
        options={cardOptions}
        value={cardId}
        required
        className="min-h-11"
        onChange={(event) => {
          setCardId(event.target.value);
          setFieldErrors((prev) => ({ ...prev, cardId: undefined }));
          setSubmitError(null);
        }}
        {...(fieldErrors.cardId ? { error: t(fieldErrors.cardId) } : {})}
      >
        {search.named && search.cards.map((item) => <NamedCardOption key={item.id} card={item} />)}
      </Select>
      <Input
        type="text"
        label={t("m56.tap.record.reader")}
        value={readerId}
        required
        maxLength={64}
        className="min-h-11"
        onChange={(event) => {
          setReaderId(event.target.value);
          setFieldErrors((prev) => ({ ...prev, readerId: undefined }));
          setSubmitError(null);
        }}
        {...(fieldErrors.readerId ? { error: t(fieldErrors.readerId) } : {})}
      />
      <Select
        label={t("m56.tap.record.result")}
        options={resultOptions}
        value={result}
        className="min-h-11"
        onChange={(event) => {
          setResult(event.target.value as TapResult);
          setFieldErrors((prev) => ({ ...prev, deniedReason: undefined }));
          setSubmitError(null);
        }}
      />
      {result === "denied" && (
        <Select
          label={t("m56.tap.record.deniedReason")}
          options={deniedOptions}
          value={deniedReason}
          required
          className="min-h-11"
          onChange={(event) => {
            setDeniedReason(event.target.value as AccessDeniedReason);
            setFieldErrors((prev) => ({ ...prev, deniedReason: undefined }));
            setSubmitError(null);
          }}
          {...(fieldErrors.deniedReason ? { error: t(fieldErrors.deniedReason) } : {})}
        />
      )}
      {submitError && (
        <p role="alert" className="text-body-sm text-danger-text">
          {t(submitError)}
        </p>
      )}
      <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
        <Button
          variant="secondary"
          className="min-h-11"
          disabled={recordTap.isPending}
          onClick={onClose}
        >
          {t("common.cancel")}
        </Button>
        <Button type="submit" variant="primary" className="min-h-11" disabled={recordTap.isPending}>
          {recordTap.isPending ? t("m56.action.saving") : t("m56.tap.record.submit")}
        </Button>
      </div>
    </form>
  );
}

/** The whole list is asked for when the form opens; until then, or without a network, the newest cards serve. */
function AccessTapCards({
  newest,
  ...props
}: Omit<Parameters<typeof AccessTapFields>[0], "cards"> & {
  readonly newest: readonly CampusCard[];
}) {
  const cards = useCampusCards();
  return <AccessTapFields {...props} cards={cards.data?.items ?? newest} />;
}

/** L3 offline-capable door access tap modal (`m56.wallet.manage` only; taps go only through the outbox). */
export function AccessTapForm({ onNotice }: { readonly onNotice: (key: MessageKey) => void }) {
  const t = useText();
  const canManage = useM56Permission("m56.wallet.manage");
  const deviceId = useThisDeviceId();
  const recordTap = useRecordAccessTap();
  const newest = useCampusCards({ page: 1, pageSize: 100 });
  const [open, setOpen] = useState(false);

  if (!canManage) return null;

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Modal
        open={open}
        onOpenChange={setOpen}
        trigger={
          <Button variant="primary" className="min-h-11" disabled={deviceId === null}>
            {t("m56.tap.record.open")}
          </Button>
        }
        title={t("m56.tap.record.title")}
        description={t("m56.tap.record.description")}
      >
        {open && deviceId !== null && (
          <AccessTapCards
            newest={newest.data?.items ?? []}
            deviceId={deviceId}
            recordTap={recordTap}
            onClose={() => setOpen(false)}
            onNotice={onNotice}
          />
        )}
      </Modal>
      {deviceId === null && (
        <p className="text-body-sm text-text-secondary">{t("m56.tap.record.deviceRequired")}</p>
      )}
    </div>
  );
}
