import { StockCountInputSchema, type InventoryStore, type StockCount } from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import { useCreateStockCount, useSetStockCountStatus } from "@nexus/services";
import { Button, Input, Modal, Select } from "@nexus/ui-core";
import { useRef, useState, type FormEvent } from "react";
import { useOnline } from "../../app/RouteGuard";
import { formField, useInventoryWrite } from "./actionError";

export function PlanCount({
  storeId,
  stores,
}: {
  readonly storeId: string | null;
  readonly stores: ReadonlyMap<string, InventoryStore>;
}) {
  const t = useText();
  const online = useOnline();
  const create = useCreateStockCount();
  const { busy, error, setError, save } = useInventoryWrite();
  const [open, setOpen] = useState(false);
  const options = [...stores.values()]
    .filter((store) => store.active)
    .map(({ id, name }) => ({ value: id, label: name }));
  const initialStore = options.find(({ value }) => value === storeId) ?? options[0];

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!online || !navigator.onLine) return;
    const data = new FormData(event.currentTarget);
    const parsed = StockCountInputSchema.safeParse({
      storeId: formField(data, "store"),
      scheduledOn: formField(data, "date"),
    });
    if (!parsed.success) {
      setError("m57.action.invalid");
      return;
    }
    void save(async () => {
      await create.mutateAsync(parsed.data);
      setOpen(false);
    });
  }

  return (
    <div className="space-y-2">
      <Modal
        open={open}
        onOpenChange={(next) => {
          if (busy) return;
          setError(null);
          setOpen(next);
        }}
        trigger={
          <Button className="min-h-11 min-w-11" disabled={!online || !options.length}>
            {t("m57.countAction.plan")}
          </Button>
        }
        title={t("m57.countAction.plan")}
      >
        <form noValidate onSubmit={submit} className="space-y-3">
          <fieldset disabled={busy} className="min-w-0 space-y-3">
            <Select
              name="store"
              label={t("m57.store.label")}
              defaultValue={initialStore?.value}
              options={options}
              required
              className="min-h-11"
            />
            <Input
              name="date"
              type="date"
              required
              label={t("m57.countAction.date")}
              className="min-h-11"
            />
          </fieldset>
          {!online && <p className="text-body-sm text-text-secondary">{t("m57.action.offline")}</p>}
          {error && (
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
              onClick={() => setOpen(false)}
            >
              {t("common.cancel")}
            </Button>
            <Button type="submit" className="min-h-11 min-w-11" disabled={!online || busy}>
              {t("common.save")}
            </Button>
          </div>
        </form>
      </Modal>
      {!online && <p className="text-body-sm text-text-secondary">{t("m57.action.offline")}</p>}
    </div>
  );
}

type CountAction = "counting" | "submitted" | "approved" | "cancelled";
type ConfirmedCountAction = Exclude<CountAction, "counting">;

export function CountActions({
  count,
  canManage,
  canCount,
  viewerStaffIds,
  unsentLines,
}: {
  readonly count: StockCount;
  readonly canManage: boolean;
  readonly canCount: boolean;
  readonly viewerStaffIds: ReadonlySet<string>;
  readonly unsentLines: boolean;
}) {
  const t = useText();
  const online = useOnline();
  const update = useSetStockCountStatus();
  const { busy, error, setError, save } = useInventoryWrite();
  const [confirm, setConfirm] = useState<ConfirmedCountAction | null>(null);
  const trigger = useRef<HTMLButtonElement | null>(null);
  const heading = useRef<HTMLHeadingElement | null>(null);
  const actions: CountAction[] = [];
  if (canCount && count.status === "planned") actions.push("counting");
  if (canCount && count.status === "counting") actions.push("submitted");
  if (canManage && (count.status === "planned" || count.status === "counting")) {
    actions.push("cancelled");
  }
  if (
    canManage &&
    count.status === "submitted" &&
    viewerStaffIds.size > 0 &&
    count.submittedByStaffProfileId !== null &&
    !viewerStaffIds.has(count.submittedByStaffProfileId)
  ) {
    actions.push("approved");
  }

  function close() {
    setConfirm(null);
    setError(null);
    requestAnimationFrame(() => {
      if (trigger.current?.isConnected && !trigger.current.disabled) trigger.current.focus();
      else heading.current?.focus();
    });
  }

  function submit(status: CountAction) {
    if (!online || !navigator.onLine || !actions.includes(status) || unsentLines) return;
    void save(async () => {
      await update.mutateAsync({ stockCountId: count.id, input: { status } });
      close();
    });
  }

  if (!actions.length) return null;

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        {actions.map((action) => (
          <Button
            key={action}
            variant="secondary"
            className="min-h-11 min-w-11"
            disabled={!online || busy || unsentLines}
            onClick={(event) => {
              trigger.current = event.currentTarget;
              heading.current = event.currentTarget.closest("li")?.querySelector("h3") ?? null;
              setError(null);
              if (action === "counting") submit(action);
              else setConfirm(action);
            }}
          >
            {t(`m57.countAction.${action}`)}
          </Button>
        ))}
      </div>
      {!online && <p className="text-body-sm text-text-secondary">{t("m57.action.offline")}</p>}
      {!confirm && error && (
        <p role="alert" className="text-body-sm text-danger-text">
          {t(error)}
        </p>
      )}
      <Modal
        open={confirm !== null}
        onOpenChange={(next) => !next && !busy && close()}
        title={t(confirm ? `m57.countAction.${confirm}` : "m57.action.confirm")}
        description={confirm ? t(`m57.countConfirm.${confirm}`) : undefined}
      >
        <div className="space-y-3">
          {!online && <p className="text-body-sm text-text-secondary">{t("m57.action.offline")}</p>}
          {error && (
            <p role="alert" className="text-body-sm text-danger-text">
              {t(error)}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button
              variant="secondary"
              className="min-h-11 min-w-11"
              disabled={busy}
              onClick={close}
            >
              {t("common.back")}
            </Button>
            <Button
              className="min-h-11 min-w-11"
              disabled={!online || busy || unsentLines}
              onClick={() => confirm && submit(confirm)}
            >
              {t("m57.action.confirm")}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
