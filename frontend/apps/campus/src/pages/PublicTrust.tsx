import { applyDirection, baseLanguage, I18nProvider, SOURCE_LOCALE, useText } from "@nexus/i18n";
import { DATA_MODE } from "@nexus/services";
import { DemoBanner, Select } from "@nexus/ui-core";
import { useEffect, useRef, useState } from "react";
import { localeName } from "../app/LocaleSwitch";
import { PlatformMark } from "../app/PlatformMark";
import { useRuntime } from "../app/TenantRuntime";
import { CertificationsSection } from "../modules/m82/CertificationsSection";
import { StatusSection } from "../modules/m82/StatusSection";
import { SubProcessorsSection } from "../modules/m82/SubProcessorsSection";
import { detectBrowserLocale, readSavedLocale, writeSavedLocale } from "./PublicEnquiry";

const LOCALES: readonly string[] = [SOURCE_LOCALE, "hi-IN", "ta-IN"];
const SAVED_AS = "trust";

function startLocale(): string {
  const saved = readSavedLocale(SAVED_AS);
  if (saved !== null && LOCALES.includes(saved)) return saved;
  const language = baseLanguage(detectBrowserLocale());
  return LOCALES.find((locale) => baseLanguage(locale) === language) ?? SOURCE_LOCALE;
}

/** Public trust page at `/trust` (M82, D240): no sign-in, and nothing about any institution or person. */
export function PublicTrust() {
  const { locale: runtimeLocale } = useRuntime();
  const [locale, setLocale] = useState(startLocale);

  const runtimeLocaleRef = useRef(runtimeLocale);
  useEffect(() => {
    runtimeLocaleRef.current = runtimeLocale;
    applyDirection(locale);
  }, [locale, runtimeLocale]);
  useEffect(() => {
    return () => {
      applyDirection(runtimeLocaleRef.current);
    };
  }, []);

  return (
    <I18nProvider locale={locale}>
      <PublicTrustView
        locale={locale}
        onLocaleChange={(next) => {
          if (!LOCALES.includes(next)) return;
          writeSavedLocale(SAVED_AS, next);
          setLocale(next);
        }}
      />
    </I18nProvider>
  );
}

function PublicTrustView({
  locale,
  onLocaleChange,
}: {
  readonly locale: string;
  readonly onLocaleChange: (locale: string) => void;
}) {
  const t = useText();
  const format = { locale, timeZone: "UTC" };
  return (
    <div className="min-h-screen bg-bg-ground text-text-primary">
      {DATA_MODE === "mock" && <DemoBanner />}
      <main id="main-content" className="mx-auto max-w-5xl space-y-8 px-4 py-8 md:px-7">
        <header className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 space-y-2">
            <PlatformMark size="md" decorative />
            <h1 className="text-page-title font-semibold">{t("m82.nav.title")}</h1>
            <p className="text-body text-text-secondary">{t("m82.page.intro")}</p>
          </div>
          <Select
            label={t("m04.localeSwitch.label")}
            options={LOCALES.map((value) => ({ value, label: localeName(value, locale) }))}
            value={locale}
            onChange={(event) => onLocaleChange(event.target.value)}
          />
        </header>
        <StatusSection format={format} />
        <CertificationsSection format={format} />
        <SubProcessorsSection format={format} />
      </main>
    </div>
  );
}
