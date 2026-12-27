import {
  VisitorPassStatusSchema,
  type VisitorPass,
  type VisitorPassStatus,
} from "@nexus/contracts";
import {
  formatDateTime,
  isPseudoLocale,
  SOURCE_LOCALE,
  useText,
  type MessageKey,
} from "@nexus/i18n";
import { ApiRequestError, useMe, useVisitorPasses } from "@nexus/services";
import { Badge, Button, EmptyState, Modal, Select } from "@nexus/ui-core";
import { useState, type ReactNode } from "react";
import { Pager, pageOf, usePageState } from "../../app/Pager";
import { RecorderLink } from "../../app/RecorderLink";
import { useRuntime } from "../../app/TenantRuntime";
import { camel } from "../m38/SupportPlanList";
import { TimeQueryState } from "../m49/StaffPicker";
import { PassActions } from "./PassActions";
import { PassBadge } from "./PassBadge";
import { PassPhoto } from "./PassPhoto";
import { PassCreateDialog } from "./PassCreateDialog";

export const card = "min-w-0 space-y-1 break-words rounded-lg border border-border-default p-3";

/** Whether the signed-in viewer holds `permission` (deny by default). */
export function useM60Permission(permission: string): boolean {
  const me = useMe();
  return me.data?.permissions.includes(permission) ?? false;
}

/** Maps an M60 write error to a fixed message key; never echoes server text or user input (V-7). */
export function m60ErrorKey(
  error: unknown,
  options?: { readonly allowOffline?: boolean },
): MessageKey {
  if (!options?.allowOffline && typeof navigator !== "undefined" && navigator.onLine === false) {
    return "m60.action.offline";
  }
  if (error instanceof ApiRequestError) {
    if (error.status === 409) return "m60.action.conflict";
    if (error.status === 403) return "m60.action.forbidden";
    if (error.status === 404) return "m60.action.notFound";
    if (error.status === 422 || error.status === 400) return "m60.action.invalid";
  }
  return "m60.action.failed";
}

/** Extracts 422 field paths from an `ApiRequestError` without echoing server message text. */
export function serverFieldPaths(error: unknown): ReadonlySet<string> {
  if (!(error instanceof ApiRequestError) || error.status !== 422) return new Set();
  return new Set((error.error.details ?? []).map((detail) => detail.path));
}

export function ActionModal({
  open,
  onOpenChange,
  variant = "secondary",
  disabled,
  label,
  title,
  description,
  children,
}: {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly variant?: "primary" | "secondary";
  readonly disabled: boolean;
  readonly label: string;
  readonly title: string;
  readonly description: string;
  readonly children: ReactNode;
}) {
  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      trigger={
        <Button variant={variant} className="min-h-11" disabled={disabled}>
          {label}
        </Button>
      }
      title={title}
      description={description}
    >
      {open ? children : null}
    </Modal>
  );
}

export function FormStatus({
  online,
  error,
}: {
  readonly online: boolean;
  readonly error: MessageKey | null;
}) {
  const t = useText();
  return (
    <>
      {!online && <p className="text-body-sm text-text-secondary">{t("m60.action.offline")}</p>}
      {error && (
        <p role="alert" className="text-body-sm text-danger-text">
          {t(error)}
        </p>
      )}
    </>
  );
}

export function DialogFooter({
  busy,
  online = true,
  cancelLabel,
  submitLabel,
  submitVariant = "primary",
  onCancel,
  onSubmitClick,
}: {
  readonly busy: boolean;
  readonly online?: boolean;
  readonly cancelLabel: string;
  readonly submitLabel: string;
  readonly submitVariant?: "primary" | "danger";
  readonly onCancel: () => void;
  readonly onSubmitClick?: () => void;
}) {
  return (
    <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
      <Button variant="secondary" className="min-h-11" disabled={busy} onClick={onCancel}>
        {cancelLabel}
      </Button>
      <Button
        type={onSubmitClick ? "button" : "submit"}
        variant={submitVariant}
        className="min-h-11"
        disabled={!online || busy}
        onClick={onSubmitClick}
      >
        {submitLabel}
      </Button>
    </div>
  );
}

/** Visitor passes (M60): no phone numbers; identity documents as kind + last 4 only (D192 rule 5). */
export function PassesTab() {
  const t = useText();
  const [status, setStatus] = useState<VisitorPassStatus | "">("");
  const [notice, setNotice] = useState<MessageKey | null>(null);
  const passesFilter = status === "" ? {} : { status };
  const paging = usePageState(JSON.stringify(passesFilter));
  const passes = useVisitorPasses({ ...passesFilter, ...pageOf(paging) });
  const options = [
    { value: "", label: t("m60.filter.allStatuses") },
    ...VisitorPassStatusSchema.options.map((value) => ({
      value,
      label: t(`m60.pass.status.${camel(value)}`),
    })),
  ];

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-section-title font-semibold">{t("m60.tab.passes")}</h2>
        <PassCreateDialog onNotice={setNotice} />
      </div>
      <div aria-live="polite" aria-atomic="true">
        {notice && (
          <p role="status" className="text-body-sm text-text-primary">
            {t(notice)}
          </p>
        )}
      </div>
      <div className="max-w-xs">
        <Select
          label={t("m60.filter.status")}
          options={options}
          value={status}
          onChange={(event) => setStatus(event.target.value as VisitorPassStatus | "")}
        />
      </div>
      {!passes.data ? (
        <TimeQueryState query={passes} />
      ) : passes.data.items.length === 0 ? (
        <EmptyState title={t("common.empty")} />
      ) : (
        <ul aria-label={t("m60.tab.passes")} className="grid gap-2 sm:grid-cols-2">
          {passes.data.items.map((pass) => (
            <PassCard key={pass.id} pass={pass} onNotice={setNotice} />
          ))}
        </ul>
      )}
      <Pager state={paging} data={passes.data} loading={passes.isPlaceholderData} />
    </section>
  );
}

function PassCard({
  pass,
  onNotice,
}: {
  readonly pass: VisitorPass;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const time = (value: string) => formatDateTime(value, { locale: safeLocale, timeZone });

  return (
    <li className={card}>
      <h3 className="font-semibold">{pass.visitorName}</h3>
      <div className="flex flex-wrap gap-2">
        <Badge>{t(`m60.pass.kind.${camel(pass.kind)}`)}</Badge>
        <Badge>{t(`m60.pass.status.${camel(pass.status)}`)}</Badge>
      </div>
      <p>{pass.purpose}</p>
      {pass.organisation && <p className="text-text-secondary">{pass.organisation}</p>}
      <p className="text-body-sm">
        {t("m60.pass.expected", { from: time(pass.expectedFrom), to: time(pass.expectedTo) })}
      </p>
      {pass.badgeNumber && (
        <p className="text-body-sm">{t("m60.pass.badge", { badge: pass.badgeNumber })}</p>
      )}
      {pass.idDocumentKind && pass.idDocumentLast4 && (
        <p className="text-body-sm">
          {t("m60.pass.idDocument", {
            kind: t(`m60.pass.idKind.${camel(pass.idDocumentKind)}`),
            last4: pass.idDocumentLast4,
          })}
        </p>
      )}
      {pass.checkedInAt && (
        <p className="text-body-sm">
          {t("m60.pass.checkedInAt", { time: time(pass.checkedInAt) })}
        </p>
      )}
      {pass.checkedOutAt && (
        <p className="text-body-sm">
          {t("m60.pass.checkedOutAt", { time: time(pass.checkedOutAt) })}
        </p>
      )}
      {pass.deniedReason && (
        <p className="text-body-sm">{t("m60.pass.deniedReason", { reason: pass.deniedReason })}</p>
      )}
      {pass.deniedAt && <RecorderLink />}
      <PassActions pass={pass} onNotice={onNotice} />
      <div className="flex flex-wrap items-center gap-2">
        <PassPhoto pass={pass} onNotice={onNotice} />
        <PassBadge pass={pass} />
      </div>
    </li>
  );
}
