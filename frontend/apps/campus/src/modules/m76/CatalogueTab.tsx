import type { ExtensionKind, ExtensionVersion, MarketplaceExtension } from "@nexus/contracts";
import { isPseudoLocale, SOURCE_LOCALE, useText, type MessageKey } from "@nexus/i18n";
import {
  useExtensionVersions,
  useInstalledExtensions,
  useMarketplaceExtensions,
  useMe,
} from "@nexus/services";
import { Badge, EmptyState } from "@nexus/ui-core";
import { useRuntime } from "../../app/TenantRuntime";
import { TimeQueryState } from "../m49/StaffPicker";
import { AskButton } from "./AskButton";
import { OpenExtension } from "./OpenExtension";
import { card, MoreRows, useFormats } from "./shared";

const KIND_KEY = {
  module: "m76.kind.module",
  theme: "m76.kind.theme",
  language_pack: "m76.kind.languagePack",
} as const satisfies Readonly<Record<ExtensionKind, MessageKey>>;

function languageName(code: string, locale: string) {
  try {
    return new Intl.DisplayNames([locale], { type: "language" }).of(code) ?? code;
  } catch {
    return code;
  }
}

/** What an institution may add: reviewed extensions, and what each would be allowed to do (D242). */
export function CatalogueTab() {
  const t = useText();
  const extensions = useMarketplaceExtensions();
  const versions = useExtensionVersions();
  const installed = useInstalledExtensions(
    useMe().data?.permissions.includes("m76.marketplace.read") ?? false,
  );
  const waiting = [extensions, versions].find((query) => !query.data);
  const rows = extensions.data?.items ?? [];
  return (
    <section className="space-y-4">
      <h2 className="text-section-title font-semibold">{t("m76.tab.catalogue")}</h2>
      {waiting ? (
        <TimeQueryState query={waiting} />
      ) : rows.length === 0 ? (
        <EmptyState title={t("m76.catalogue.empty")} />
      ) : (
        <>
          <ul aria-label={t("m76.tab.catalogue")} className="space-y-3">
            {rows.map((row) => (
              <ExtensionCard
                key={row.id}
                extension={row}
                installId={installed.data?.items.find((item) => item.extensionId === row.id)?.id}
                versions={(versions.data?.items ?? [])
                  .filter((version) => version.extensionId === row.id)
                  .sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt))}
              />
            ))}
          </ul>
          {extensions.data && <MoreRows page={extensions.data} />}
        </>
      )}
    </section>
  );
}

function ExtensionCard({
  extension,
  installId,
  versions,
}: {
  readonly extension: MarketplaceExtension;
  /** The install a person may open; none when it is not installed here. */
  readonly installId: string | undefined;
  /** Newest first. */
  readonly versions: readonly ExtensionVersion[];
}) {
  const t = useText();
  const version = versions[0];
  const { locale } = useRuntime();
  const { time } = useFormats();
  const safe = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  return (
    <li className={card}>
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="font-semibold text-text-primary">{extension.name}</h3>
        <Badge>{t(KIND_KEY[extension.kind])}</Badge>
        {extension.status !== "listed" && (
          <Badge tone="warning">{t("m76.extension.notOffered")}</Badge>
        )}
      </div>
      <p>{extension.summary}</p>
      <p className="text-body-sm text-text-secondary">
        {t("m76.extension.publisher", { name: extension.publisher })}
      </p>
      {version && (
        <>
          <p className="text-body-sm text-text-secondary">
            {t("m76.version.published", {
              version: version.version,
              time: time(version.publishedAt),
            })}
          </p>
          {version.locales.length > 0 && (
            <p>
              {t("m76.version.languages", {
                languages: version.locales.map((code) => languageName(code, safe)).join(" · "),
              })}
            </p>
          )}
          <AskedPermissions version={version} />
        </>
      )}
      {installId !== undefined && <OpenExtension installId={installId} name={extension.name} />}
      <AskButton extension={extension} versions={versions} />
    </li>
  );
}

/** Every right the version asks for, with the publisher's reason, and the API scopes it uses. */
export function AskedPermissions({ version }: { readonly version: ExtensionVersion }) {
  const t = useText();
  if (version.permissions.length === 0 && version.apiScopes.length === 0) {
    return <p>{t("m76.version.noPermissions")}</p>;
  }
  return (
    <>
      <p>{t("m76.version.asksFor")}</p>
      <ul className="list-disc ps-5">
        {version.permissions.map((entry) => (
          <li key={entry.permission}>
            <code>{entry.permission}</code> — {entry.reason}
          </li>
        ))}
      </ul>
      {version.apiScopes.length > 0 && (
        <p>
          {t("m76.version.apiScopes")} <code>{version.apiScopes.join(" · ")}</code>
        </p>
      )}
    </>
  );
}
