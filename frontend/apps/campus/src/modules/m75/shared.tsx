import type { IntegrationKind } from "@nexus/contracts";
import {
  formatDateTime,
  formatNumber,
  isPseudoLocale,
  SOURCE_LOCALE,
  useText,
  type MessageKey,
} from "@nexus/i18n";
import { useRuntime } from "../../app/TenantRuntime";

export const card = "min-w-0 space-y-2 break-words rounded-lg border border-border-default p-4";

export const KIND_KEY = {
  lti: "m75.kind.lti",
  oneroster: "m75.kind.oneroster",
  google_workspace: "m75.kind.googleWorkspace",
  microsoft_365: "m75.kind.microsoft365",
  payment_gateway: "m75.kind.paymentGateway",
  messaging_gateway: "m75.kind.messagingGateway",
  government_portal: "m75.kind.governmentPortal",
  other: "m75.kind.other",
} as const satisfies Readonly<Record<IntegrationKind, MessageKey>>;

/** Times and numbers as the institution writes them; `Intl` does not know the pseudo-locale. */
export function useFormats() {
  const { locale, timeZone } = useRuntime();
  const safe = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  return {
    time: (value: string) => formatDateTime(value, { locale: safe, timeZone }),
    number: (value: number) => formatNumber(value, safe),
  };
}

/** Says so when the list is longer than the one page that was loaded. */
export function MoreRows({
  page,
}: {
  readonly page: { readonly items: readonly unknown[]; readonly total: number };
}) {
  const t = useText();
  const { number } = useFormats();
  if (page.total <= page.items.length) return null;
  return (
    <p role="status" className="text-body-sm text-text-secondary">
      {t("m75.list.truncated", { shown: number(page.items.length), total: number(page.total) })}
    </p>
  );
}
