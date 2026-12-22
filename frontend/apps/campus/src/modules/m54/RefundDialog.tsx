import {
  PosRefundReasonSchema,
  PosSaleRefundInputSchema,
  type PosSale,
  type PosSaleLine,
  type PosSaleRefund,
} from "@nexus/contracts";
import { formatMoney, isPseudoLocale, SOURCE_LOCALE, useText, type MessageKey } from "@nexus/i18n";
import { ApiRequestError, useMenuItems, useRefundPosSale } from "@nexus/services";
import { Button, Input, Modal, Select } from "@nexus/ui-core";
import { useId, useState, type FormEvent } from "react";
import { useOnline } from "../../app/RouteGuard";
import { useRuntime } from "../../app/TenantRuntime";
import { camel } from "../m38/SupportPlanList";
import { m54ErrorKey, todayIsoDate, useM54Permission } from "./actionError";
import { DialogFooter, FormStatus } from "./MenusTab";

type Kind = "refund" | "void";
const pair = (line: PosSaleLine) => JSON.stringify([line.itemId, line.unitPrice]);

/** Sold minus refunded, one line per item and price. */
function linesLeft(sale: PosSale, refunds: readonly PosSaleRefund[]): PosSaleLine[] {
  const left = new Map<string, PosSaleLine>();
  const add = (line: PosSaleLine, sign: 1 | -1) => {
    const quantity = (left.get(pair(line))?.quantity ?? 0) + sign * line.quantity;
    left.set(pair(line), { ...line, quantity });
  };
  sale.lines.forEach((line) => add(line, 1));
  refunds.flatMap((refund) => refund.lines).forEach((line) => add(line, -1));
  return [...left.values()].filter((line) => line.quantity > 0);
}

function soldToday(sale: PosSale, timeZone: string): boolean {
  const day = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  return day.format(new Date(sale.at)) === todayIsoDate(timeZone);
}

function RefundForm({
  sale,
  left,
  kinds,
  onClose,
  onNotice,
}: {
  readonly sale: PosSale;
  readonly left: readonly PosSaleLine[];
  readonly kinds: readonly Kind[];
  readonly onClose: () => void;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const group = useId();
  const online = useOnline();
  const { locale } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const menuItems = useMenuItems();
  const refund = useRefundPosSale();
  const [kind, setKind] = useState<Kind>(kinds[0]!);
  const [counts, setCounts] = useState<Readonly<Record<string, string>>>({});
  const [reason, setReason] = useState("");
  const [reasonError, setReasonError] = useState(false);
  const [error, setError] = useState<MessageKey | null>(null);

  const nameOf = (id: string) =>
    menuItems.data?.items.find((item) => item.id === id)?.name ?? t("m54.preorder.unknownItem");
  const money = (amount: number) => formatMoney(amount, sale.currency, safeLocale);
  const chosen = left.map((line) => ({ ...line, quantity: Number(counts[pair(line)] ?? "0") }));
  const valid = chosen.every(
    ({ quantity }, i) =>
      Number.isInteger(quantity) && quantity >= 0 && quantity <= left[i]!.quantity,
  );
  const lines = kind === "void" ? sale.lines : valid ? chosen.filter((l) => l.quantity > 0) : [];
  const total = lines.reduce((sum, line) => sum + line.quantity * line.unitPrice, 0);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!online) return setError("m54.action.offline");
    if (!reason) return setReasonError(true);
    const input = PosSaleRefundInputSchema.safeParse(
      kind === "void" ? { kind, reason } : { kind, reason, lines },
    );
    if (!input.success) return setError("m54.action.invalid");
    setError(null);
    try {
      await refund.mutateAsync({ saleId: sale.id, input: input.data });
      onClose();
      onNotice("m54.refund.saved");
    } catch (err) {
      const conflict = err instanceof ApiRequestError && err.status === 409;
      setError(conflict ? "m54.refund.conflict" : m54ErrorKey(err));
    }
  }

  return (
    <form noValidate onSubmit={(event) => void handleSubmit(event)} className="space-y-3">
      <fieldset>
        <legend className="sr-only">{t("m54.refund.open")}</legend>
        {kinds.map((value) => (
          <label key={value} className="flex min-h-11 items-center gap-2 text-body-sm">
            <input
              type="radio"
              name={group}
              checked={kind === value}
              onChange={() => (setKind(value), setError(null))}
            />
            {t(value === "void" ? "m54.refund.void" : "m54.refund.items")}
          </label>
        ))}
      </fieldset>
      {kind === "refund" &&
        left.map((line) => (
          <Input
            key={pair(line)}
            type="number"
            min={0}
            max={line.quantity}
            label={`${nameOf(line.itemId)} (${money(line.unitPrice)})`}
            description={t("m54.refund.left", { count: line.quantity })}
            value={counts[pair(line)] ?? "0"}
            className="min-h-11"
            onChange={(event) => {
              setCounts({ ...counts, [pair(line)]: event.target.value });
              setError(null);
            }}
          />
        ))}
      <Select
        label={t("m54.refund.reason")}
        placeholder={t("common.selectOption")}
        options={PosRefundReasonSchema.options.map((value) => ({
          value,
          label: t(`m54.refund.reason.${camel(value)}`),
        }))}
        value={reason}
        required
        className="min-h-11"
        onChange={(event) => (setReason(event.target.value), setReasonError(false))}
        {...(reasonError ? { error: t("common.required") } : {})}
      />
      {sale.payment !== "meal_plan" && (
        <p className="text-body font-semibold text-text-primary">
          {t("m54.refund.amount", { amount: money(total) })}
        </p>
      )}
      {sale.payment === "cash" && (
        <p className="text-body-sm text-text-secondary">{t("m54.refund.cashNote")}</p>
      )}
      <FormStatus online={online} error={error} />
      <DialogFooter
        busy={refund.isPending}
        disabled={!online}
        cancelLabel={t("common.cancel")}
        submitLabel={t(refund.isPending ? "m54.action.saving" : "m54.refund.submit")}
        onCancel={onClose}
      />
    </form>
  );
}

/** Online-only refund or void of one till sale (`m54.menu.manage`); nothing left to undo → no button. */
export function RefundDialog({
  sale,
  refunds,
  saleName,
  onNotice,
}: {
  readonly sale: PosSale;
  readonly refunds: readonly PosSaleRefund[];
  readonly saleName: string;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const online = useOnline();
  const { timeZone } = useRuntime();
  const canManage = useM54Permission("m54.menu.manage");
  const [open, setOpen] = useState(false);
  const left = linesLeft(sale, refunds);
  const kinds: Kind[] = [];
  if (sale.payment !== "meal_plan" && left.length > 0) kinds.push("refund");
  if (refunds.length === 0 && soldToday(sale, timeZone)) kinds.push("void");
  if (!canManage || kinds.length === 0) return null;

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Modal
        open={open}
        onOpenChange={setOpen}
        trigger={
          <Button
            variant="secondary"
            className="min-h-11"
            disabled={!online}
            aria-label={`${t("m54.refund.open")} — ${saleName}`}
          >
            {t("m54.refund.open")}
          </Button>
        }
        title={t("m54.refund.open")}
        description={saleName}
      >
        {open && (
          <RefundForm
            sale={sale}
            left={left}
            kinds={kinds}
            onClose={() => setOpen(false)}
            onNotice={onNotice}
          />
        )}
      </Modal>
      {!online && <p className="text-body-sm text-text-secondary">{t("m54.action.offline")}</p>}
    </div>
  );
}
