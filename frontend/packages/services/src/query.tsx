import {
  deleteCached,
  getCached,
  setCached,
  type NexusOfflineDB,
  type OfflineScope,
} from "@nexus/offline";
import {
  QueryClient,
  QueryClientProvider,
  defaultShouldDehydrateQuery,
  useQuery,
  useQueryClient,
  type QueryClientConfig,
  type QueryKey,
  type QueryMeta,
  type UseQueryResult,
} from "@tanstack/react-query";
import {
  PersistQueryClientProvider,
  type PersistedClient,
  type Persister,
} from "@tanstack/react-query-persist-client";
import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useEffect,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { ApiClient, ApiRequestError } from "./client";
import { serverDeviceId } from "./device";
import { DATA_MODE, type DataMode } from "./config";
import { queryKeys, type KeyScope } from "./keys";
import { cutList, type CutList } from "./pages";
import { getMockScenario, useSession, type SessionIdentity, type SignOutGuard } from "./session";

/** Cache key of the whole persisted query client inside the user's encrypted L1 store. */
export const PERSIST_CACHE_KEY = "nexus.query-client";
/** Persisted data older than this is dropped on restore. */
export const PERSIST_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

/** 4xx answers never change on retry; network errors and 5xx get two more tries. */
export function shouldRetry(failureCount: number, error: unknown): boolean {
  if (error instanceof ApiRequestError && error.status > 0 && error.status < 500) return false;
  return failureCount < 2;
}

export function createNexusQueryClient(config?: QueryClientConfig): QueryClient {
  return new QueryClient({
    ...config,
    defaultOptions: {
      ...config?.defaultOptions,
      queries: {
        retry: shouldRetry,
        gcTime: PERSIST_MAX_AGE_MS,
        ...config?.defaultOptions?.queries,
      },
      mutations: { retry: false, ...config?.defaultOptions?.mutations },
    },
  });
}

/** A persister that sign-out can pause before it wipes the user's data. */
export interface OfflinePersister extends Persister, SignOutGuard {}

/** Query-cache persister on `@nexus/offline` (encrypted, scoped to one tenant + user). */
export function createOfflinePersister(
  db: NexusOfflineDB,
  scope: OfflineScope,
  throttleMs = 1000,
): OfflinePersister {
  let latest: PersistedClient | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let paused = false;
  let inflight: Promise<void> = Promise.resolve();
  const write = (): Promise<void> => {
    timer = null;
    if (paused || !latest) return inflight;
    const client = latest;
    latest = null;
    // Writes run one at a time and re-check `paused`, so none lands after a sign-out wipe (O-3).
    inflight = inflight.then(async () => {
      if (!paused) await setCached(db, scope, PERSIST_CACHE_KEY, client);
    });
    return inflight;
  };
  const schedule = (): Promise<void> | undefined => {
    if (throttleMs <= 0) return write();
    timer ??= setTimeout(() => void write().catch(() => undefined), throttleMs);
    return undefined;
  };
  return {
    persistClient(client) {
      latest = client;
      if (!paused) return schedule();
    },
    async pause() {
      paused = true;
      if (timer) clearTimeout(timer);
      timer = null;
      await inflight.catch(() => undefined);
    },
    resume() {
      paused = false;
      if (latest) void schedule()?.catch(() => undefined);
    },
    async restoreClient() {
      const entry = await getCached<PersistedClient>(db, scope, PERSIST_CACHE_KEY);
      return entry?.data;
    },
    async removeClient() {
      await deleteCached(db, scope, PERSIST_CACHE_KEY);
    },
  };
}

export interface ServicesContextValue {
  readonly client: ApiClient;
  readonly scope: KeyScope | null;
  readonly db: NexusOfflineDB;
  readonly tenantFrozen: boolean;
}

const ServicesContext = createContext<ServicesContextValue | null>(null);

export function useServices(): ServicesContextValue {
  const value = useContext(ServicesContext);
  if (!value) throw new Error("useServices must be used inside <NexusQueryProvider>");
  return value;
}

/** True after a write in the current session was refused with `423 tenant_frozen` (resets on sign-out / user switch). */
export function useTenantFrozen(): boolean {
  return useServices().tenantFrozen;
}

export interface NexusQueryProviderProps {
  readonly children?: ReactNode;
  /** Persisted caches from another app version are dropped (`buster`). */
  readonly appVersion: string;
  readonly mode?: DataMode;
  /** Builds the QueryClient for each signed-in scope (tests turn off retry delays here). */
  readonly createClient?: () => QueryClient;
  readonly persistThrottleMs?: number;
}

/** One QueryClient per signed-in user; its cache is persisted encrypted in IndexedDB (L1, O-1). */
export function NexusQueryProvider({
  children,
  appVersion,
  mode = DATA_MODE,
  createClient = createNexusQueryClient,
  persistThrottleMs,
}: NexusQueryProviderProps) {
  const { session, db, registerSignOutGuard, expire } = useSession();
  const tenantId = session?.tenantId ?? null;
  const userId = session?.userId ?? null;
  const scope = useMemo<SessionIdentity | null>(
    () => (tenantId !== null && userId !== null ? { tenantId, userId } : null),
    [tenantId, userId],
  );
  const scopeKey = scope ? `${scope.tenantId}:${scope.userId}` : null;
  const [frozenScopeKey, setFrozenScopeKey] = useState<string | null>(null);
  useEffect(() => {
    setFrozenScopeKey(null);
  }, [scopeKey]);
  const tenantFrozen = scopeKey !== null && frozenScopeKey === scopeKey;

  const queryClient = useMemo(
    () => createClient(),
    // A new client per user, so nothing cached for one person reaches the next.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [scope],
  );
  const client = useMemo(
    () =>
      new ApiClient({
        mode,
        identity: () => scope,
        scenario: getMockScenario,
        onUnauthorized: expire,
        onTenantFrozen: () => {
          if (scopeKey) setFrozenScopeKey(scopeKey);
        },
        deviceId: serverDeviceId,
      }),
    [mode, scope, scopeKey, expire],
  );
  const services = useMemo<ServicesContextValue>(
    () => ({
      client,
      scope,
      db,
      tenantFrozen,
    }),
    [client, scope, db, tenantFrozen],
  );
  const persister = useMemo(
    () => (scope ? createOfflinePersister(db, scope, persistThrottleMs) : null),
    [db, scope, persistThrottleMs],
  );
  useEffect(() => {
    if (!persister) return;
    const unregister = registerSignOutGuard(persister);
    // A replaced persister (user switch, unmount) never writes again.
    return () => {
      unregister();
      void persister.pause();
    };
  }, [persister, registerSignOutGuard]);

  const inner = <ServicesContext.Provider value={services}>{children}</ServicesContext.Provider>;
  if (!persister) return <QueryClientProvider client={queryClient}>{inner}</QueryClientProvider>;
  return (
    <PersistQueryClientProvider
      client={queryClient}
      persistOptions={{
        persister,
        buster: appVersion,
        maxAge: PERSIST_MAX_AGE_MS,
        dehydrateOptions: { shouldDehydrateQuery: shouldPersistQuery },
      }}
    >
      {inner}
    </PersistQueryClientProvider>
  );
}

/** Query `meta` for L0 data that must never be written to the device (e.g. the audit log, M06). */
export const NO_PERSIST = { persist: false } as const;

/** Persist successful queries unless they opt out with `meta: NO_PERSIST`. */
export function shouldPersistQuery(
  query: Parameters<typeof defaultShouldDehydrateQuery>[0],
): boolean {
  return defaultShouldDehydrateQuery(query) && query.meta?.["persist"] !== false;
}

export interface ScopedQueryOptions {
  /** Shows the last answer until the next one is there, e.g. while turning a page. */
  readonly keepPrevious?: boolean;
  readonly gcTime?: number;
}

/** Whether an answer belongs to this user and tenant; a kept one must never be somebody else's (O-3). */
const isOf = (scope: KeyScope, key: QueryKey | undefined) =>
  queryKeys.scope(scope).every((part, i) => key?.[i] === part);

/** A query for the signed-in user; disabled (never fetched) while signed out. */
export function useScopedQuery<T>(
  key: (scope: KeyScope) => QueryKey,
  fetch: (client: ApiClient, signal: AbortSignal) => Promise<T>,
  enabled = true,
  meta?: QueryMeta,
  options: ScopedQueryOptions = {},
): UseQueryResult<T, Error> {
  const { client, scope } = useServices();
  return useQuery<T, Error>({
    queryKey: scope ? key(scope) : ["signed-out"],
    queryFn: ({ signal }) => fetch(client, signal),
    enabled: scope !== null && enabled,
    ...(meta ? { meta } : {}),
    ...(options.keepPrevious && scope
      ? { placeholderData: (last, query) => (isOf(scope, query?.queryKey) ? last : undefined) }
      : {}),
    ...(options.gcTime === undefined ? {} : { gcTime: options.gcTime }),
  });
}

/** The longest list on the screen that could not be loaded whole, or `null`; the app says so (NEX-893). */
export function useCutList(): CutList | null {
  const queryClient = useQueryClient();
  const subscribe = useCallback(
    (notify: () => void) => queryClient.getQueryCache().subscribe(notify),
    [queryClient],
  );
  const text = useSyncExternalStore(subscribe, () => {
    let longest: CutList | null = null;
    for (const query of queryClient.getQueryCache().findAll({ type: "active" })) {
      const cut = cutList(query.state.data);
      if (cut && cut.total > (longest?.total ?? 0)) longest = cut;
    }
    return longest ? `${longest.shown}/${longest.total}` : "";
  });
  return useMemo(() => {
    if (text === "") return null;
    const [shown = 0, total = 0] = text.split("/").map(Number);
    return { shown, total };
  }, [text]);
}

/** When this query's data last came from the server (UTC ISO), for the "last synced" label; `null` = never. */
export function useLastSynced(queryKey: QueryKey): string | null {
  const queryClient = useQueryClient();
  const hash = JSON.stringify(queryKey);
  const subscribe = useCallback(
    (notify: () => void) => queryClient.getQueryCache().subscribe(notify),
    [queryClient],
  );
  const updatedAt = useSyncExternalStore(subscribe, () => {
    return queryClient.getQueryState(JSON.parse(hash) as QueryKey)?.dataUpdatedAt ?? 0;
  });
  return updatedAt > 0 ? new Date(updatedAt).toISOString() : null;
}
