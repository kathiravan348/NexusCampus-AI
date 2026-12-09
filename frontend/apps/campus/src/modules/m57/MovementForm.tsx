import { StockMovementInputSchema, type InventoryStore, type StockItem } from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useMe, useRecordStockMovement, useStaffEmployments } from "@nexus/services";
import { Button, Input, Modal, Select, Textarea } from "@nexus/ui-core";
import { createContext, useContext, useState, type FormEvent, type ReactNode } from "react";
import { useOnline } from "../../app/RouteGuard";
import { useRuntime } from "../../app/TenantRuntime";
import { readFailed } from "../m35/MasteryList";
import { camel } from "../m38/SupportPlanList";
import { TimeQueryState, useM49StaffName } from "../m49/StaffPicker";
import { practicalTimeAsUtc } from "../m89/PracticalTab";
import { formField, formQuantity, useInventoryWrite } from "./actionError";

const KINDS = ["receipt", "issue", "transfer_out", "adjustment"] as const;

const MovementWriter = createContext<
  ReturnType<typeof useRecordStockMovement>["mutateAsync"] | null
>(null);

export function MovementWrites({ children }: { readonly children: ReactNode }) {
  const { mutateAsync } = useRecordStockMovement();
  return <MovementWriter.Provider value={mutateAsync}>{children}</MovementWriter.Provider>;
}

function movementLocalTime(instant: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(instant);
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((entry) => entry.type === type)?.value;
  return `${part("year")}-${part("month")}-${part("day")}T${part("hour")}:${part("minute")}`;
}

function OwnRecipientPicker() {
  const t = useText();
  const { timeZone } = useRuntime();
  const me = useMe();
  const today = movementLocalTime(new Date(), timeZone).slice(0, 10);
  const viewer = me.data;
  const options = viewer?.roleProfiles
    .filter(
      (profile) =>
        profile.kind === "staff" &&
        profile.personId === viewer.person.id &&
        profile.status === "active" &&
        profile.effectiveFrom <= today &&
        (profile.effectiveTo === null || profile.effectiveTo >= today),
    )
    .map(({ id }) => ({ value: id, label: viewer.person.legalName }));
  return (
    <Select
      name="staff"
      label={t("m57.movement.staff")}
      className="min-h-11"
      required
      options={[{ value: "", label: t("m57.action.choose") }, ...(options ?? [])]}
    />
  );
}

function RecipientPicker() {
  const t = useText();
  const { timeZone } = useRuntime();
  const online = useOnline();
  const staff = useStaffEmployments();
  const staffName = useM49StaffName();
  const today = movementLocalTime(new Date(), timeZone).slice(0, 10);
  if (!staff.data || readFailed(staff)) {
    return online ? <TimeQueryState query={staff} /> : <OwnRecipientPicker />;
  }

  const ids = new Set(
    staff.data.items
      .filter(
        (row) =>
          (row.status === "active" || row.status === "on_notice") &&
          row.startDate <= today &&
          (row.endDate === null || row.endDate >= today),
      )
      .map((row) => row.staffProfileId),
  );
  return (
    <Select
      name="staff"
      label={t("m57.movement.staff")}
      className="min-h-11"
      required
      options={[
        { value: "", label: t("m57.action.choose") },
        ...[...ids].map((id, index) => ({ value: id, label: staffName(id, index) })),
      ]}
    />
  );
}

export function MovementForm({
  storeId,
  stores,
  items,
  canReadStaff,
}: {
  readonly storeId: string | null;
  readonly stores: readonly InventoryStore[];
  readonly items: readonly StockItem[];
  readonly canReadStaff: boolean;
}) {
  const t = useText();
  const { timeZone } = useRuntime();
  const record = useContext(MovementWriter);
  const { busy, error, setError, save } = useInventoryWrite("m57.movement.conflict");
  const [clientId, setClientId] = useState<string | null>(null);
  const [kind, setKind] = useState<(typeof KINDS)[number]>("receipt");
  const [selectedStore, setSelectedStore] = useState("");
  const [status, setStatus] = useState<MessageKey | null>(null);
  const options = stores
    .filter((store) => store.active)
    .map(({ id, name }) => ({ value: id, label: name }));
  const itemOptions = items
    .filter((item) => item.active)
    .map(({ id, name }) => ({ value: id, label: name }));
  const placeholder = { value: "", label: t("m57.action.choose") };

  function open() {
    setError(null);
    setKind("receipt");
    const preferredStore = options.find(({ value }) => value === storeId);
    setSelectedStore(preferredStore?.value ?? options[0]?.value ?? "");
    setClientId(crypto.randomUUID());
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!record) return;
    const data = new FormData(event.currentTarget);
    const localTime = formField(data, "occurredAt");
    const reason = formField(data, "reason");
    if (kind === "adjustment" && !reason) {
      setError("m57.movement.reasonRequired");
      return;
    }
    const staff = kind === "issue" ? formField(data, "staff") : "";
    if (kind === "issue" && !staff) {
      setError("m57.action.invalid");
      return;
    }
    const parsed = StockMovementInputSchema.safeParse({
      clientId,
      storeId: selectedStore,
      stockItemId: formField(data, "item"),
      kind,
      quantity: formQuantity(formField(data, "quantity")),
      counterpartStoreId: kind === "transfer_out" ? formField(data, "counterpart") : null,
      issuedToStaffProfileId: staff || null,
      reason: reason || null,
      occurredAt: practicalTimeAsUtc(localTime, timeZone),
    });
    if (!parsed.success) {
      setError("m57.action.invalid");
      return;
    }
    void save(async () => {
      const result = await record(parsed.data);
      setStatus(result.queued ? "m57.action.queued" : "m57.action.saved");
      setClientId(null);
    });
  }

  return (
    <>
      <Modal
        open={clientId !== null}
        onOpenChange={(next) => {
          if (next) open();
          else if (!busy) setClientId(null);
        }}
        trigger={
          <Button className="min-h-11 min-w-11" disabled={!options.length || !itemOptions.length}>
            {t("m57.movement.record")}
          </Button>
        }
        title={t("m57.movement.record")}
        description={t("m57.movement.timeZone", { timeZone })}
      >
        {clientId && (
          <form noValidate onSubmit={submit} className="space-y-3">
            <fieldset disabled={busy} className="min-w-0 space-y-3">
              <Select
                label={t("m57.store.label")}
                value={selectedStore}
                onChange={(event) => setSelectedStore(event.target.value)}
                options={options}
                className="min-h-11"
                required
              />
              <Select
                name="item"
                label={t("m57.movement.item")}
                options={[placeholder, ...itemOptions]}
                className="min-h-11"
                required
              />
              <Select
                label={t("m57.movement.kind")}
                value={kind}
                onChange={(event) => {
                  const value = event.target.value;
                  setKind(KINDS.find((option) => option === value) ?? "receipt");
                }}
                options={KINDS.map((value) => ({
                  value,
                  label: t(
                    value === "transfer_out"
                      ? "m57.movement.transfer"
                      : `m57.movementKind.${camel(value)}`,
                  ),
                }))}
                className="min-h-11"
              />
              <Input
                name="quantity"
                label={t("m57.action.quantity")}
                type="number"
                step={1}
                required
                className="min-h-11"
              />
              {kind === "transfer_out" && (
                <Select
                  key={selectedStore}
                  name="counterpart"
                  label={t("m57.movement.destination")}
                  options={[placeholder, ...options.filter(({ value }) => value !== selectedStore)]}
                  className="min-h-11"
                  required
                />
              )}
              {kind === "issue" && (canReadStaff ? <RecipientPicker /> : <OwnRecipientPicker />)}
              <Textarea
                name="reason"
                label={t("m57.movement.reason")}
                required={kind === "adjustment"}
              />
              <Input
                name="occurredAt"
                label={t("m57.movement.occurredAt")}
                type="datetime-local"
                defaultValue={movementLocalTime(new Date(), timeZone)}
                required
                className="min-h-11"
              />
            </fieldset>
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
                onClick={() => setClientId(null)}
              >
                {t("common.cancel")}
              </Button>
              <Button type="submit" className="min-h-11 min-w-11" disabled={busy}>
                {t("common.save")}
              </Button>
            </div>
          </form>
        )}
      </Modal>
      {status && (
        <p role="status" className="text-body-sm text-text-secondary">
          {t(status)}
        </p>
      )}
    </>
  );
}
