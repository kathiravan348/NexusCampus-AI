import { StockCountLineInputSchema, type StockCount, type StockItem } from "@nexus/contracts";
import { formatDateTime, formatNumber, isPseudoLocale, SOURCE_LOCALE, useText } from "@nexus/i18n";
import { useRecordStockCountLine, useStockCountLines, useStockLevels } from "@nexus/services";
import { Button, EmptyState, Input, Modal, Select, Textarea } from "@nexus/ui-core";
import { createContext, useContext, useState, type FormEvent, type ReactNode } from "react";
import { useRuntime } from "../../app/TenantRuntime";
import { readFailed } from "../m35/MasteryList";
import { TimeQueryState } from "../m49/StaffPicker";
import { formField, formQuantity, useInventoryWrite } from "./actionError";

const CountLineWriter = createContext<
  ReturnType<typeof useRecordStockCountLine>["mutateAsync"] | null
>(null);

export function CountLineWrites({ children }: { readonly children: ReactNode }) {
  const { mutateAsync } = useRecordStockCountLine();
  return <CountLineWriter.Provider value={mutateAsync}>{children}</CountLineWriter.Provider>;
}

export function CountLineForm({
  detailId,
  count,
  itemsById,
  canRecord,
  queuedItems,
  onQueued,
}: {
  readonly detailId: string;
  readonly count: StockCount;
  readonly itemsById: ReadonlyMap<string, StockItem>;
  readonly canRecord: boolean;
  readonly queuedItems: ReadonlySet<string>;
  readonly onQueued: (itemId: string) => void;
}) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const lines = useStockCountLines(count.id);
  const countLines = lines.data?.items;

  return (
    <div id={detailId} className="space-y-2 border-t border-border-default pt-3">
      <h4 className="text-body-sm font-semibold text-text-primary">{t("m57.counts.linesTitle")}</h4>
      {!countLines || readFailed(lines) ? (
        <TimeQueryState query={lines} />
      ) : countLines.length === 0 ? (
        <EmptyState title={t("m57.counts.linesEmpty")} />
      ) : (
        <ul aria-label={t("m57.counts.linesTitle")} className="space-y-2">
          {countLines.map((line) => {
            const item = itemsById.get(line.stockItemId);
            return (
              <li
                key={line.id}
                className="space-y-1 rounded-md border border-border-default p-3 text-body-sm"
              >
                <p className="break-words font-semibold text-text-primary">
                  {item?.name ?? t("m57.stock.unknownItem")}
                </p>
                <div className="flex flex-wrap gap-x-4 gap-y-1 tabular-nums text-text-secondary">
                  <span>
                    {t("m57.counts.expected", {
                      quantity: formatNumber(line.expectedQuantity, safeLocale),
                    })}
                  </span>
                  <span>
                    {t("m57.counts.counted", {
                      quantity: formatNumber(line.countedQuantity, safeLocale),
                    })}
                  </span>
                  <span>
                    {t("m57.counts.variance", {
                      quantity: formatNumber(line.variance, safeLocale),
                    })}
                  </span>
                </div>
                {line.note && (
                  <p className="break-words text-text-secondary">
                    {t("m57.counts.note", { note: line.note })}
                  </p>
                )}
                <p className="text-text-secondary">
                  {t("m57.counts.countedAt", {
                    date: formatDateTime(line.countedAt, { locale: safeLocale, timeZone }),
                  })}
                </p>
              </li>
            );
          })}
        </ul>
      )}
      {canRecord && countLines && !readFailed(lines) && (
        <RecordCountLine
          count={count}
          items={[...itemsById.values()].filter(
            (item) =>
              !queuedItems.has(item.id) && !countLines.some((line) => line.stockItemId === item.id),
          )}
          onQueued={onQueued}
        />
      )}
    </div>
  );
}

function RecordCountLine({
  count,
  items,
  onQueued,
}: {
  readonly count: StockCount;
  readonly items: readonly StockItem[];
  readonly onQueued: (itemId: string) => void;
}) {
  const t = useText();
  const { locale } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const levels = useStockLevels(count.storeId);
  const record = useContext(CountLineWriter);
  const { busy, error, setError, save } = useInventoryWrite("m57.countAction.conflict");
  const [clientId, setClientId] = useState<string | null>(null);
  const [itemId, setItemId] = useState("");
  const [quantity, setQuantity] = useState("");
  const expected =
    levels.data && !readFailed(levels)
      ? (levels.data.items.find((level) => level.stockItemId === itemId)?.onHand ?? 0)
      : null;
  const countedQuantity = formQuantity(quantity);
  const noteRequired =
    expected !== null && Number.isFinite(countedQuantity) && countedQuantity !== expected;

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!record) return;
    if (expected === null || !items.some((item) => item.id === itemId)) return;
    const note = formField(new FormData(event.currentTarget), "note");
    if (noteRequired && !note) {
      setError("m57.countAction.noteRequired");
      return;
    }
    const parsed = StockCountLineInputSchema.safeParse({
      clientId,
      stockCountId: count.id,
      stockItemId: itemId,
      countedQuantity,
      note: note || null,
      countedAt: new Date().toISOString(),
    });
    if (!parsed.success) {
      setError("m57.action.invalid");
      return;
    }
    void save(async () => {
      const result = await record(parsed.data);
      if (result.queued) onQueued(itemId);
      setClientId(null);
    });
  }

  if (items.length === 0 && !clientId) return null;

  return (
    <Modal
      open={clientId !== null}
      onOpenChange={(next) => {
        if (busy) return;
        setError(null);
        if (next) {
          setItemId(items[0]?.id ?? "");
          setQuantity("");
          setClientId(crypto.randomUUID());
        } else {
          setClientId(null);
        }
      }}
      trigger={<Button className="min-h-11 min-w-11">{t("m57.countAction.record")}</Button>}
      title={t("m57.countAction.record")}
    >
      <form noValidate onSubmit={submit} className="space-y-3">
        <fieldset disabled={busy} className="min-w-0 space-y-3">
          <Select
            label={t("m57.movement.item")}
            value={itemId}
            onChange={(event) => {
              setItemId(event.target.value);
              setError(null);
            }}
            options={items.map(({ id, name }) => ({ value: id, label: name }))}
            required
            className="min-h-11"
          />
          {expected === null ? (
            <TimeQueryState query={levels} />
          ) : (
            <p className="text-body-sm text-text-secondary">
              {t("m57.counts.expected", { quantity: formatNumber(expected, safeLocale) })}
            </p>
          )}
          <Input
            label={t("m57.countAction.quantity")}
            type="number"
            min={0}
            step={1}
            value={quantity}
            onChange={(event) => {
              setQuantity(event.target.value);
              setError(null);
            }}
            required
            className="min-h-11"
          />
          <Textarea
            name="note"
            label={t("m57.countAction.note")}
            required={noteRequired}
            error={error === "m57.countAction.noteRequired" ? t(error) : undefined}
            onChange={() => setError(null)}
          />
        </fieldset>
        {error && error !== "m57.countAction.noteRequired" && (
          <p role="alert" className="text-body-sm text-danger-text">
            {t(error)}
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="secondary"
            className="min-h-11 min-w-11"
            disabled={busy}
            onClick={() => setClientId(null)}
          >
            {t("common.cancel")}
          </Button>
          <Button type="submit" className="min-h-11 min-w-11" disabled={busy || expected === null}>
            {t("common.save")}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
