import { GateRestrictionEndInputSchema, type GateRestriction } from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useEndGateRestriction, useGateRestrictions } from "@nexus/services";
import { Badge, Button, EmptyState, Input, Modal, Switch } from "@nexus/ui-core";
import { useState, type FormEvent } from "react";
import { Pager, pageOf, usePageState } from "../../app/Pager";
import { useOnline } from "../../app/RouteGuard";
import { camel, useCalendarDate } from "../m38/SupportPlanList";
import { TimeQueryState } from "../m49/StaffPicker";
import { card, DialogFooter, m60ErrorKey, serverFieldPaths, useM60Permission } from "./PassesTab";
import { RestrictionForm } from "./RestrictionForm";

/** Gate restrictions (M60): who the gate must stop and limits on who may collect a learner. */
export function RestrictionsTab() {
  const t = useText();
  const [activeOnly, setActiveOnly] = useState(true);
  const [notice, setNotice] = useState<MessageKey | null>(null);
  const restrictionsFilter = activeOnly ? { active: true } : {};
  const paging = usePageState(JSON.stringify(restrictionsFilter));
  const restrictions = useGateRestrictions({ ...restrictionsFilter, ...pageOf(paging) });

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-section-title font-semibold">{t("m60.tab.restrictions")}</h2>
        <RestrictionForm onNotice={setNotice} />
      </div>
      <div aria-live="polite" aria-atomic="true">
        {notice && (
          <p role="status" className="text-body-sm text-text-primary">
            {t(notice)}
          </p>
        )}
      </div>
      <Switch
        label={t("m60.restriction.activeOnly")}
        checked={activeOnly}
        onCheckedChange={setActiveOnly}
      />
      {!restrictions.data ? (
        <TimeQueryState query={restrictions} />
      ) : restrictions.data.items.length === 0 ? (
        <EmptyState title={t("common.empty")} />
      ) : (
        <ul aria-label={t("m60.tab.restrictions")} className="grid gap-2 sm:grid-cols-2">
          {restrictions.data.items.map((row) => (
            <RestrictionCard key={row.id} restriction={row} onNotice={setNotice} />
          ))}
        </ul>
      )}
      <Pager state={paging} data={restrictions.data} loading={restrictions.isPlaceholderData} />
    </section>
  );
}

function RestrictionCard({
  restriction,
  onNotice,
}: {
  readonly restriction: GateRestriction;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const date = useCalendarDate();
  const today = new Date().toISOString().slice(0, 10);
  const ended = restriction.activeTo !== null && restriction.activeTo < today;

  return (
    <li className={card}>
      <h3 className="font-semibold">{restriction.subjectName}</h3>
      <div className="flex flex-wrap gap-2">
        <Badge>{t(`m60.restriction.kind.${camel(restriction.kind)}`)}</Badge>
        {ended && <Badge>{t("m60.restriction.ended")}</Badge>}
      </div>
      <p>{restriction.note}</p>
      <p className="text-body-sm">
        {restriction.activeTo === null
          ? t("m60.restriction.from", { from: date(restriction.activeFrom) })
          : t("m60.restriction.period", {
              from: date(restriction.activeFrom),
              to: date(restriction.activeTo),
            })}
      </p>
      {!ended && <EndRestrictionAction restriction={restriction} onNotice={onNotice} />}
    </li>
  );
}

function EndRestrictionAction({
  restriction,
  onNotice,
}: {
  readonly restriction: GateRestriction;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const online = useOnline();
  const canManage = useM60Permission("m60.visitor.manage");
  const end = useEndGateRestriction();
  const [open, setOpen] = useState(false);
  const [activeTo, setActiveTo] = useState(() => new Date().toISOString().slice(0, 10));
  const [fieldError, setFieldError] = useState<MessageKey | null>(null);
  const [submitError, setSubmitError] = useState<MessageKey | null>(null);

  if (!canManage) return null;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!online) return setSubmitError("m60.action.offline");
    const parsed = GateRestrictionEndInputSchema.safeParse({ activeTo });
    if (!parsed.success || activeTo < restriction.activeFrom) {
      setFieldError("m60.restriction.create.activeToInvalid");
      setSubmitError(null);
      return;
    }
    setFieldError(null);
    setSubmitError(null);
    try {
      await end.mutateAsync({ restrictionId: restriction.id, input: parsed.data });
      setOpen(false);
      onNotice("m60.restriction.endedNotice");
    } catch (err) {
      if (serverFieldPaths(err).has("activeTo")) {
        setFieldError("m60.restriction.create.activeToInvalid");
      } else {
        setSubmitError(m60ErrorKey(err));
      }
    }
  }

  return (
    <div className="space-y-1 pt-2">
      <Modal
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (!next) {
            setFieldError(null);
            setSubmitError(null);
          }
        }}
        trigger={
          <Button variant="secondary" className="min-h-11" disabled={!online}>
            {t("m60.restriction.end.open")}
          </Button>
        }
        title={t("m60.restriction.end.title")}
        description={t("m60.restriction.end.description")}
      >
        <form noValidate onSubmit={(e) => void handleSubmit(e)} className="space-y-3">
          <Input
            type="date"
            label={t("m60.restriction.end.date")}
            value={activeTo}
            required
            className="min-h-11"
            onChange={(e) => {
              setActiveTo(e.target.value);
              setFieldError(null);
              setSubmitError(null);
            }}
            {...(fieldError ? { error: t(fieldError) } : {})}
          />
          {!online && <p className="text-body-sm text-text-secondary">{t("m60.action.offline")}</p>}
          {submitError && (
            <p role="alert" className="text-body-sm text-danger-text">
              {t(submitError)}
            </p>
          )}
          <DialogFooter
            busy={end.isPending}
            online={online}
            cancelLabel={t("common.cancel")}
            submitLabel={end.isPending ? t("m60.action.saving") : t("m60.restriction.end.submit")}
            submitVariant="danger"
            onCancel={() => setOpen(false)}
          />
        </form>
      </Modal>
      {!online && <p className="text-body-sm text-text-secondary">{t("m60.action.offline")}</p>}
    </div>
  );
}
