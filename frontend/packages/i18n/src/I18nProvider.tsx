import {
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { IntlProvider } from "react-intl";
import { applyDirection } from "./direction";
import {
  hasTranslationCatalog,
  loadCatalog,
  loadedCatalog,
  SOURCE_LOCALE,
  baseLanguage,
  isPseudoLocale,
  resolveMessages,
  type InstitutionType,
  type MissingMessage,
  type TextOverrides,
} from "./catalogs";

export interface I18nProviderProps {
  /** BCP 47 locale of the user, e.g. `en-IN`, `ta-IN`, or the pseudo-locale `en-XA`. */
  locale: string;
  /** Terminology pack of the institution type. */
  typePack?: InstitutionType;
  /** Tenant text overrides for this locale (C-2). */
  group?: TextOverrides;
  institution?: TextOverrides;
  campus?: TextOverrides;
  /** Called for each key that falls back to English or names no known message. */
  onMissing?: (missing: MissingMessage) => void;
  children: ReactNode;
}

/**
 * Gives its children translated, institution-overridable texts (via `useText`) and sets
 * `<html lang dir>` for the locale.
 */
export function I18nProvider({
  locale,
  typePack,
  group,
  institution,
  campus,
  onMissing,
  children,
}: I18nProviderProps) {
  // Latest callback without re-resolving messages when only the callback changes.
  const onMissingRef = useRef(onMissing);
  useLayoutEffect(() => {
    onMissingRef.current = onMissing;
  });

  const base = baseLanguage(locale);
  const subscribe = useCallback(
    (notify: () => void) => {
      let active = true;
      const request = () => {
        void loadCatalog(base).then(
          () => {
            if (active) notify();
          },
          () => {
            if (active) window.addEventListener("online", request, { once: true });
          },
        );
      };
      if (hasTranslationCatalog(base) && !loadedCatalog(base)) request();
      return () => {
        active = false;
        window.removeEventListener("online", request);
      };
    },
    [base],
  );
  const isReady = () => !hasTranslationCatalog(base) || loadedCatalog(base) !== undefined;
  const pending = !useSyncExternalStore(subscribe, isReady, isReady);

  const textLocale = pending ? SOURCE_LOCALE : locale;
  const messages = useMemo(
    () =>
      resolveMessages({
        locale: textLocale,
        typePack,
        ...(pending ? {} : { group, institution, campus }),
        onMissing: (missing) => onMissingRef.current?.(missing),
      }),
    [textLocale, pending, typePack, group, institution, campus],
  );

  // Layout effect: set `dir` before the browser paints, so a right-to-left language never flashes left-to-right.
  useLayoutEffect(() => {
    applyDirection(locale);
  }, [locale]);

  // Intl has no data for the pseudo-locale; it formats numbers and dates like English.
  const intlLocale = isPseudoLocale(textLocale) ? SOURCE_LOCALE : textLocale;

  return (
    <IntlProvider locale={intlLocale} defaultLocale={SOURCE_LOCALE} messages={messages}>
      {children}
    </IntlProvider>
  );
}
