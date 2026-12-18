import {
  PreOrderInputSchema,
  type DailyMenu,
  type MenuItem,
  type PreOrder,
} from "@nexus/contracts";
import { formatDate, isPseudoLocale, SOURCE_LOCALE, useText, type MessageKey } from "@nexus/i18n";
import { useCancelPreOrder, useMealPlans, usePlacePreOrder } from "@nexus/services";
import { Button, Checkbox, Modal, Select } from "@nexus/ui-core";
import { useMemo, useState, type FormEvent } from "react";
import { useOnline } from "../../app/RouteGuard";
import { useRuntime } from "../../app/TenantRuntime";
import { camel } from "../m38/SupportPlanList";
import { usePatientName } from "../m61/usePatientName";
import {
  m54ErrorKey,
  serverFieldPaths,
  todayIsoDate,
  toggleValue,
  useM54Permission,
} from "./actionError";
import { DialogFooter, FormStatus } from "./MenusTab";

type FieldName = "learnerId" | "dailyMenuId" | "itemIds";
type FieldErrors = Partial<Record<FieldName, MessageKey>>;

function mapPreOrderErrors(paths: ReadonlySet<string>): FieldErrors {
  const next: FieldErrors = {};
  if (paths.has("learnerId")) next.learnerId = "m54.preorder.create.learnerRequired";
  if (paths.has("dailyMenuId")) next.dailyMenuId = "m54.preorder.create.menuRequired";
  if (paths.has("itemIds")) next.itemIds = "m54.preorder.create.itemsRequired";
  return next;
}

function LearnerOption({ learnerId }: { readonly learnerId: string }) {
  return <option value={learnerId}>{usePatientName("learner", learnerId)}</option>;
}

function PreOrderForm({
  learnerIds,
  menus,
  itemById,
  onClose,
  onResult,
}: {
  readonly learnerIds: readonly string[];
  readonly menus: readonly DailyMenu[];
  readonly itemById: ReadonlyMap<string, MenuItem>;
  readonly onClose: () => void;
  readonly onResult: (key: MessageKey) => void;
}) {
  const t = useText();
  const online = useOnline();
  const { locale, timeZone } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const mealPlans = useMealPlans();
  const placeOrder = usePlacePreOrder();

  const ownLearners = useMemo(
    () => [...new Set([...learnerIds, ...(mealPlans.data?.items ?? []).map((p) => p.learnerId)])],
    [learnerIds, mealPlans.data],
  );
  const upcomingMenus = useMemo(() => {
    const today = todayIsoDate(timeZone);
    return menus.filter((menu) => menu.publishedAt !== null && menu.date >= today);
  }, [menus, timeZone]);

  const [learnerId, setLearnerId] = useState("");
  const [dailyMenuId, setDailyMenuId] = useState("");
  const [itemIds, setItemIds] = useState<string[]>([]);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [submitError, setSubmitError] = useState<MessageKey | null>(null);

  const effectiveLearnerId = learnerId || ownLearners[0] || "";
  const effectiveMenuId = dailyMenuId || upcomingMenus[0]?.id || "";
  const selectedMenu = upcomingMenus.find((m) => m.id === effectiveMenuId) ?? null;

  const menuItems = useMemo(() => {
    if (!selectedMenu) return [];
    return selectedMenu.itemIds
      .map((id) => itemById.get(id))
      .filter((item): item is MenuItem => item !== undefined && item.active);
  }, [selectedMenu, itemById]);

  const menuOptions = upcomingMenus.map((menu) => ({
    value: menu.id,
    label: t("m54.preorder.menu", {
      date: formatDate(menu.date, { locale: safeLocale, timeZone }),
      service: t(`m54.service.${camel(menu.service)}`),
    }),
  }));

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!online) return setSubmitError("m54.action.offline");

    const errors: FieldErrors = {};
    if (!effectiveLearnerId) errors.learnerId = "m54.preorder.create.learnerRequired";
    if (!effectiveMenuId) errors.dailyMenuId = "m54.preorder.create.menuRequired";
    if (itemIds.length === 0) errors.itemIds = "m54.preorder.create.itemsRequired";
    if (Object.keys(errors).length > 0) return (setFieldErrors(errors), setSubmitError(null));

    const parsed = PreOrderInputSchema.safeParse({
      learnerId: effectiveLearnerId,
      dailyMenuId: effectiveMenuId,
      itemIds,
    });
    if (!parsed.success) {
      const next = mapPreOrderErrors(
        new Set(parsed.error.issues.map((i) => String(i.path[0] ?? ""))),
      );
      setFieldErrors(next);
      setSubmitError(Object.keys(next).length > 0 ? null : "m54.action.invalid");
      return;
    }

    setFieldErrors({});
    setSubmitError(null);
    try {
      const created = await placeOrder.mutateAsync(parsed.data);
      onClose();
      onResult(
        created.status === "refused_allergy"
          ? "m54.preorder.refusedAllergy"
          : "m54.preorder.placed",
      );
    } catch (err) {
      const next = mapPreOrderErrors(serverFieldPaths(err));
      if (Object.keys(next).length > 0) {
        setFieldErrors(next);
        setSubmitError(null);
      } else {
        setSubmitError(m54ErrorKey(err));
      }
    }
  }

  return (
    <form noValidate onSubmit={(event) => void handleSubmit(event)} className="space-y-3">
      <div className="space-y-1">
        <label
          htmlFor="m54-preorder-learner"
          className="block text-body-sm font-medium text-text-primary"
        >
          {t("m54.preorder.create.learner")}
        </label>
        <select
          id="m54-preorder-learner"
          value={effectiveLearnerId}
          required
          className="min-h-11 w-full rounded-md border border-border-strong bg-bg-surface px-3 py-2 text-body text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary"
          onChange={(e) => {
            setLearnerId(e.target.value);
            setFieldErrors((p) => ({ ...p, learnerId: undefined }));
            setSubmitError(null);
          }}
        >
          {ownLearners.map((id) => (
            <LearnerOption key={id} learnerId={id} />
          ))}
        </select>
        {fieldErrors.learnerId && (
          <p className="text-body-sm text-danger-text">{t(fieldErrors.learnerId)}</p>
        )}
      </div>
      {upcomingMenus.length === 0 ? (
        <p className="text-body-sm text-text-secondary">{t("m54.preorder.create.noMenus")}</p>
      ) : (
        <>
          <Select
            label={t("m54.preorder.create.menu")}
            options={menuOptions}
            value={effectiveMenuId}
            required
            className="min-h-11"
            onChange={(e) => {
              setDailyMenuId(e.target.value);
              setItemIds([]);
              setFieldErrors((p) => ({ ...p, dailyMenuId: undefined, itemIds: undefined }));
              setSubmitError(null);
            }}
            {...(fieldErrors.dailyMenuId ? { error: t(fieldErrors.dailyMenuId) } : {})}
          />
          <fieldset className="space-y-2">
            <legend className="text-body-sm font-medium text-text-primary">
              {t("m54.preorder.create.items")}
            </legend>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {menuItems.map((item) => (
                <Checkbox
                  key={item.id}
                  label={item.name}
                  checked={itemIds.includes(item.id)}
                  containerClassName="min-h-11 items-center"
                  onCheckedChange={(checked) => {
                    setItemIds((prev) => toggleValue(prev, item.id, checked === true));
                    setFieldErrors((p) => ({ ...p, itemIds: undefined }));
                    setSubmitError(null);
                  }}
                />
              ))}
            </div>
            {fieldErrors.itemIds && (
              <p className="text-body-sm text-danger-text">{t(fieldErrors.itemIds)}</p>
            )}
          </fieldset>
        </>
      )}
      <FormStatus online={online} error={submitError} />
      <DialogFooter
        busy={placeOrder.isPending}
        disabled={!online || upcomingMenus.length === 0}
        cancelLabel={t("common.cancel")}
        submitLabel={
          placeOrder.isPending ? t("m54.action.saving") : t("m54.preorder.create.submit")
        }
        onCancel={onClose}
      />
    </form>
  );
}

/** Online-only pre-order modal (`m54.preorder.create`). Never reads or shows a learner's allergies. */
export function PreOrderDialog({
  learnerIds,
  menus,
  itemById,
  onNotice,
}: {
  readonly learnerIds: readonly string[];
  readonly menus: readonly DailyMenu[];
  readonly itemById: ReadonlyMap<string, MenuItem>;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const online = useOnline();
  const canPreorder = useM54Permission("m54.preorder.create");
  const [open, setOpen] = useState(false);
  if (!canPreorder) return null;

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Modal
        open={open}
        onOpenChange={setOpen}
        trigger={
          <Button variant="primary" className="min-h-11" disabled={!online}>
            {t("m54.preorder.create.open")}
          </Button>
        }
        title={t("m54.preorder.create.title")}
        description={t("m54.preorder.create.description")}
      >
        {open && (
          <PreOrderForm
            learnerIds={learnerIds}
            menus={menus}
            itemById={itemById}
            onClose={() => setOpen(false)}
            onResult={onNotice}
          />
        )}
      </Modal>
      {!online && <p className="text-body-sm text-text-secondary">{t("m54.action.offline")}</p>}
    </div>
  );
}

/** Online-only cancel button with confirmation for a `placed` pre-order (`m54.preorder.create`). */
export function CancelPreOrderButton({
  order,
  onNotice,
}: {
  readonly order: PreOrder;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const online = useOnline();
  const canPreorder = useM54Permission("m54.preorder.create");
  const cancelOrder = useCancelPreOrder();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<MessageKey | null>(null);

  if (!canPreorder || order.status !== "placed") return null;

  async function handleConfirm() {
    if (!online) return setError("m54.action.offline");
    setError(null);
    try {
      await cancelOrder.mutateAsync({ preOrderId: order.id });
      setOpen(false);
      onNotice("m54.preorder.cancelled");
    } catch (err) {
      setError(m54ErrorKey(err));
    }
  }

  return (
    <Modal
      open={open}
      onOpenChange={(next) => (setOpen(next), next || setError(null))}
      trigger={
        <Button variant="secondary" className="min-h-11" disabled={!online}>
          {t("m54.preorder.cancel.open")}
        </Button>
      }
      title={t("m54.preorder.cancel.title")}
      description={t("m54.preorder.cancel.confirm")}
    >
      <div className="space-y-4">
        <FormStatus online={online} error={error} />
        <DialogFooter
          busy={cancelOrder.isPending}
          disabled={!online}
          cancelLabel={t("m54.preorder.cancel.keep")}
          submitLabel={
            cancelOrder.isPending ? t("m54.action.saving") : t("m54.preorder.cancel.submit")
          }
          submitVariant="danger"
          onCancel={() => setOpen(false)}
          onSubmitClick={() => void handleConfirm()}
        />
      </div>
    </Modal>
  );
}
