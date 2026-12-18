import {
  DailyMenuInputSchema,
  MealServiceSchema,
  type DailyMenu,
  type MealService,
  type MenuItem,
} from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useAddDailyMenu, usePublishDailyMenu, useTenant } from "@nexus/services";
import { Button, Checkbox, Input, Modal, Select } from "@nexus/ui-core";
import { useState, type FormEvent } from "react";
import { useOnline } from "../../app/RouteGuard";
import { useRuntime } from "../../app/TenantRuntime";
import { camel } from "../m38/SupportPlanList";
import {
  m54ErrorKey,
  serverFieldPaths,
  todayIsoDate,
  toggleValue,
  useM54Permission,
} from "./actionError";
import { DialogFooter, FormStatus } from "./MenusTab";

type FieldName = "campusId" | "date" | "itemIds";
type FieldErrors = Partial<Record<FieldName, MessageKey>>;

function mapDailyMenuErrors(paths: ReadonlySet<string>): FieldErrors {
  const next: FieldErrors = {};
  if (paths.has("campusId")) next.campusId = "m54.dailyMenu.campusRequired";
  if (paths.has("date")) next.date = "m54.dailyMenu.dateRequired";
  if (paths.has("itemIds")) next.itemIds = "m54.dailyMenu.itemsRequired";
  return next;
}

function DailyMenuForm({
  activeItems,
  onClose,
  onSuccess,
}: {
  readonly activeItems: readonly MenuItem[];
  readonly onClose: () => void;
  readonly onSuccess: () => void;
}) {
  const t = useText();
  const online = useOnline();
  const { timeZone } = useRuntime();
  const tenant = useTenant();
  const addMenu = useAddDailyMenu();
  const campuses = tenant.data?.campuses ?? [];

  const [campusId, setCampusId] = useState("");
  const [date, setDate] = useState(() => todayIsoDate(timeZone));
  const [service, setService] = useState<MealService>("lunch");
  const [itemIds, setItemIds] = useState<string[]>([]);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [submitError, setSubmitError] = useState<MessageKey | null>(null);

  const effectiveCampusId = campusId || campuses[0]?.id || "";
  const campusOptions = campuses.map((c) => ({ value: c.id, label: c.name }));
  const serviceOptions = MealServiceSchema.options.map((value) => ({
    value,
    label: t(`m54.service.${camel(value)}`),
  }));

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!online) return setSubmitError("m54.action.offline");

    const errors: FieldErrors = {};
    if (!effectiveCampusId) errors.campusId = "m54.dailyMenu.campusRequired";
    if (!date) errors.date = "m54.dailyMenu.dateRequired";
    if (itemIds.length === 0) errors.itemIds = "m54.dailyMenu.itemsRequired";
    if (Object.keys(errors).length > 0) return (setFieldErrors(errors), setSubmitError(null));

    const parsed = DailyMenuInputSchema.safeParse({
      campusId: effectiveCampusId,
      date,
      service,
      itemIds,
    });
    if (!parsed.success) {
      const next = mapDailyMenuErrors(
        new Set(parsed.error.issues.map((issue) => String(issue.path[0] ?? ""))),
      );
      setFieldErrors(next);
      setSubmitError(Object.keys(next).length > 0 ? null : "m54.action.invalid");
      return;
    }

    setFieldErrors({});
    setSubmitError(null);
    try {
      await addMenu.mutateAsync(parsed.data);
      onClose();
      onSuccess();
    } catch (err) {
      const next = mapDailyMenuErrors(serverFieldPaths(err));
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
      <Select
        label={t("m54.dailyMenu.campus")}
        options={campusOptions}
        value={effectiveCampusId}
        required
        className="min-h-11"
        onChange={(e) => {
          setCampusId(e.target.value);
          setFieldErrors((p) => ({ ...p, campusId: undefined }));
          setSubmitError(null);
        }}
        {...(fieldErrors.campusId ? { error: t(fieldErrors.campusId) } : {})}
      />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Input
          type="date"
          label={t("m54.dailyMenu.date")}
          value={date}
          required
          className="min-h-11"
          onChange={(e) => {
            setDate(e.target.value);
            setFieldErrors((p) => ({ ...p, date: undefined }));
            setSubmitError(null);
          }}
          {...(fieldErrors.date ? { error: t(fieldErrors.date) } : {})}
        />
        <Select
          label={t("m54.dailyMenu.service")}
          options={serviceOptions}
          value={service}
          className="min-h-11"
          onChange={(e) => setService(e.target.value as MealService)}
        />
      </div>
      <fieldset className="space-y-2">
        <legend className="text-body-sm font-medium text-text-primary">
          {t("m54.dailyMenu.items")}
        </legend>
        {activeItems.length === 0 ? (
          <p className="text-body-sm text-text-secondary">{t("m54.menu.noActiveItems")}</p>
        ) : (
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {activeItems.map((item) => (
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
        )}
        {fieldErrors.itemIds && (
          <p role="alert" className="text-body-sm text-danger-text">
            {t(fieldErrors.itemIds)}
          </p>
        )}
      </fieldset>
      <FormStatus online={online} error={submitError} />
      <DialogFooter
        busy={addMenu.isPending}
        disabled={!online || activeItems.length === 0}
        cancelLabel={t("common.cancel")}
        submitLabel={addMenu.isPending ? t("m54.action.saving") : t("m54.dailyMenu.submit")}
        onCancel={onClose}
      />
    </form>
  );
}

/** Online-only modal to add a daily canteen menu (`m54.menu.manage`). */
export function DailyMenuDialog({
  activeItems,
  onNotice,
}: {
  readonly activeItems: readonly MenuItem[];
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const online = useOnline();
  const canManage = useM54Permission("m54.menu.manage");
  const [open, setOpen] = useState(false);

  if (!canManage) return null;

  return (
    <Modal
      open={open}
      onOpenChange={setOpen}
      trigger={
        <Button variant="secondary" className="min-h-11" disabled={!online}>
          {t("m54.dailyMenu.add.open")}
        </Button>
      }
      title={t("m54.dailyMenu.add.title")}
      description={t("m54.dailyMenu.add.description")}
    >
      {open && (
        <DailyMenuForm
          activeItems={activeItems}
          onClose={() => setOpen(false)}
          onSuccess={() => onNotice("m54.dailyMenu.added")}
        />
      )}
    </Modal>
  );
}

/** Online-only publish confirmation button for an unpublished daily menu (`m54.menu.manage`). */
export function PublishDailyMenuButton({
  menu,
  onNotice,
}: {
  readonly menu: DailyMenu;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const online = useOnline();
  const canManage = useM54Permission("m54.menu.manage");
  const publish = usePublishDailyMenu();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<MessageKey | null>(null);

  if (!canManage || menu.publishedAt !== null) return null;

  async function handleConfirm() {
    if (!online) return setError("m54.action.offline");
    setError(null);
    try {
      await publish.mutateAsync({ dailyMenuId: menu.id });
      setOpen(false);
      onNotice("m54.dailyMenu.published");
    } catch (err) {
      setError(m54ErrorKey(err));
    }
  }

  return (
    <Modal
      open={open}
      onOpenChange={(next) => (setOpen(next), next || setError(null))}
      trigger={
        <Button variant="primary" className="min-h-11" disabled={!online}>
          {t("m54.dailyMenu.publish.open")}
        </Button>
      }
      title={t("m54.dailyMenu.publish.title")}
      description={t("m54.dailyMenu.publish.confirm")}
    >
      <div className="space-y-4">
        <FormStatus online={online} error={error} />
        <DialogFooter
          busy={publish.isPending}
          disabled={!online}
          cancelLabel={t("common.cancel")}
          submitLabel={
            publish.isPending ? t("m54.action.saving") : t("m54.dailyMenu.publish.submit")
          }
          onCancel={() => setOpen(false)}
          onSubmitClick={() => void handleConfirm()}
        />
      </div>
    </Modal>
  );
}
