import { PAGE_SIZE_MAX } from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import { handlers, INSTITUTION, mockDb, TENANT, USER } from "@nexus/mocks";
import { createOfflineDb } from "@nexus/offline";
import {
  createNexusQueryClient,
  NexusQueryProvider,
  SessionProvider,
  useSession,
} from "@nexus/services";
import { DemoBanner, type ThemeName } from "@nexus/ui-core";
import { delay, http, HttpResponse } from "msw";
import { setupWorker } from "msw/browser";
import { useEffect, useState } from "react";
import { TenantRuntime, useRuntime } from "../../app/TenantRuntime";
import { AccreditationPage } from "./AccreditationPage";

export type AccreditationStoryState =
  "ready" | "loading" | "empty" | "error" | "reader" | "offline";

const worker = setupWorker(...handlers);
let started: Promise<unknown> | undefined;
const frameworks = "*/api/v1/accreditation-frameworks";

export async function prepareAccreditationStory(state: AccreditationStoryState) {
  worker.resetHandlers();
  worker.use(
    http.get("*/api/v1/locale-settings", () => {
      const institution = mockDb.institutions.find(({ id }) => id === INSTITUTION.northbridge);
      if (!institution) return new HttpResponse(null, { status: 404 });
      const locale = institution.locale;
      return HttpResponse.json({
        ...locale,
        supportedLocales: [...new Set([...locale.supportedLocales, "en-XA", "ur"])],
      });
    }),
  );
  if (state === "loading") {
    worker.use(
      http.get(frameworks, async () => {
        await delay("infinite");
        return HttpResponse.json({ items: [], page: 1, pageSize: PAGE_SIZE_MAX, total: 0 });
      }),
    );
  }
  if (state === "empty") {
    worker.use(
      http.get(frameworks, () =>
        HttpResponse.json({ items: [], page: 1, pageSize: PAGE_SIZE_MAX, total: 0 }),
      ),
    );
  }
  if (state === "error") {
    worker.use(http.get(frameworks, () => new HttpResponse(null, { status: 500 })));
  }
  started ??= worker.start({ quiet: true, onUnhandledFrame: "bypass" });
  await started;
}

type Appearance = { readonly locale: string; readonly theme: ThemeName };
export type AccreditationStoryProps = Appearance & { readonly state: AccreditationStoryState };

const makeClient = () =>
  createNexusQueryClient({ defaultOptions: { queries: { retry: false, networkMode: "always" } } });

function StoryScreen({ locale, theme }: Appearance) {
  const { setLocale, setMode } = useRuntime();
  useEffect(() => setLocale(locale), [locale, setLocale]);
  useEffect(() => setMode(theme), [theme, setMode]);
  return (
    <main className="space-y-3">
      <DemoBanner />
      <AccreditationPage />
    </main>
  );
}

function StorySession({ state, ...appearance }: AccreditationStoryProps) {
  const t = useText();
  const { session, signIn } = useSession();
  const userId = state === "reader" ? USER.nbElena : USER.nbRobert;
  const active = session?.tenantId === TENANT.northbridge && session.userId === userId;
  useEffect(() => {
    if (!active) signIn(TENANT.northbridge, userId);
  }, [active, signIn, userId]);

  if (!active) return <p role="status">{t("common.loading")}</p>;
  return (
    <NexusQueryProvider appVersion="accreditation-story" mode="mock" createClient={makeClient}>
      <TenantRuntime>
        <StoryScreen {...appearance} />
      </TenantRuntime>
    </NexusQueryProvider>
  );
}

export function AccreditationStory({ state, ...appearance }: AccreditationStoryProps) {
  const [db] = useState(() => createOfflineDb(`m72-story-${crypto.randomUUID()}`));
  useEffect(() => {
    if (state !== "offline") return;
    // Simulate the UI's connection state while the mock worker supplies previously loaded records.
    const previous = Object.getOwnPropertyDescriptor(navigator, "onLine");
    Object.defineProperty(navigator, "onLine", { configurable: true, value: false });
    window.dispatchEvent(new Event("offline"));
    return () => {
      if (previous) Object.defineProperty(navigator, "onLine", previous);
      else Reflect.deleteProperty(navigator, "onLine");
      window.dispatchEvent(new Event("online"));
    };
  }, [state]);
  useEffect(
    () => () => {
      void db.delete();
    },
    [db],
  );

  return (
    <SessionProvider db={db} mode="mock">
      <StorySession state={state} {...appearance} />
    </SessionProvider>
  );
}
