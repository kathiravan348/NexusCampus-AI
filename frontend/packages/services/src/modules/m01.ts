import {
  AcademicCalendarSchema,
  CampusSchema,
  GroupSchema,
  IdSchema,
  InstitutionLaunchSchema,
  InstitutionReadinessSchema,
  InstitutionSchema,
  InstitutionTypeProfileSchema,
  InstitutionTypeSchema,
  LocaleSchema,
  LocaleSettingsSchema,
  NameSchema,
  PAGE_SIZE_MAX,
  pageSchema,
  type AcademicCalendar,
  type Campus,
  type InstitutionLaunch,
  type InstitutionReadiness,
  type LaunchStepKey,
  type LocaleSettings,
} from "@nexus/contracts";
import {
  useMutation,
  useQueries,
  useQuery,
  useQueryClient,
  type UseQueryResult,
} from "@tanstack/react-query";
import { z } from "zod";
import { queryKeys } from "../keys";
import { useScopedQuery, useServices } from "../query";
import { useSession } from "../session";

/** One demo tenant on the sign-in screen with its personas (mock mode). */
export const DemoTenantEntrySchema = z.strictObject({
  tenantId: IdSchema,
  name: NameSchema,
  type: InstitutionTypeSchema,
  defaultLocale: LocaleSchema,
  personas: z.array(
    z.strictObject({ userId: IdSchema, labelKey: z.string().min(1), roleId: IdSchema }),
  ),
});
export type DemoTenantEntry = z.infer<typeof DemoTenantEntrySchema>;
export const DemoTenantListSchema = z.array(DemoTenantEntrySchema);

/** The signed-in tenant: its group (`null` = standalone institution), institutions and campuses. */
export const TenantResponseSchema = z.strictObject({
  group: GroupSchema.nullable(),
  institutions: z.array(InstitutionSchema),
  campuses: z.array(CampusSchema),
});
export type TenantResponse = z.infer<typeof TenantResponseSchema>;

export const CalendarPageSchema = pageSchema(AcademicCalendarSchema);

const institutionPath = (id: string, leaf: string) =>
  `/institutions/${encodeURIComponent(id)}/${leaf}`;

/** Demo sign-in list; needs no session. */
export function useDemoTenants() {
  const { client } = useServices();
  return useQuery({
    queryKey: queryKeys.demoTenants(),
    queryFn: ({ signal }) =>
      client.get("/demo-tenants", DemoTenantListSchema, undefined, { signal }),
  });
}

export function useTenant() {
  return useScopedQuery(queryKeys.m01.tenant, (client, signal) =>
    client.get("/tenant", TenantResponseSchema, undefined, { signal }),
  );
}

/** Type profile of one institution; idle while `institutionId` is `null`. */
export function useInstitutionProfile(institutionId: string | null) {
  const id = institutionId ?? "";
  return useScopedQuery(
    (s) => queryKeys.m01.institutionProfile(s, id),
    (client, signal) =>
      client.get(institutionPath(id, "profile"), InstitutionTypeProfileSchema, undefined, {
        signal,
      }),
    institutionId !== null,
  );
}

/** Academic calendars of one institution; idle while `institutionId` is `null`. */
export function useCalendars(institutionId: string | null) {
  const id = institutionId ?? "";
  return useScopedQuery(
    (s) => queryKeys.m01.calendars(s, id),
    (client, signal) =>
      client.get(
        institutionPath(id, "calendars"),
        CalendarPageSchema,
        { pageSize: PAGE_SIZE_MAX },
        { signal },
      ),
    institutionId !== null,
  );
}

/** The calendars of all institutions of the tenant together; one that cannot be read is left out. */
export function useAllCalendars() {
  const { client, scope } = useServices();
  const tenant = useTenant();
  const ids = tenant.data?.institutions.map((row) => row.id) ?? [];
  const pages = useQueries({
    queries: scope
      ? ids.map((id) => ({
          queryKey: queryKeys.m01.calendars(scope, id),
          queryFn: ({ signal }: { signal: AbortSignal }) =>
            client.get(
              institutionPath(id, "calendars"),
              CalendarPageSchema,
              { pageSize: PAGE_SIZE_MAX },
              { signal },
            ),
        }))
      : [],
    combine: joinCalendars,
  });
  return { rows: pages.rows, loading: (tenant.isPending && !tenant.data) || pages.loading };
}

/** Stands outside the hook, so its result stays the same object until a page changes. */
function joinCalendars(pages: readonly UseQueryResult<{ items: AcademicCalendar[] }>[]) {
  return {
    rows: pages.flatMap((page) => page.data?.items ?? []),
    loading: pages.some((page) => page.isPending && !page.data),
  };
}

/** Locale settings of one institution, or of the tenant's first institution when `null`. */
export function useLocaleSettings(institutionId: string | null = null) {
  return useScopedQuery(
    (s) => queryKeys.m01.localeSettings(s, institutionId),
    (client, signal) =>
      client.get("/locale-settings", LocaleSettingsSchema, { institutionId }, { signal }),
  );
}

/** Input payload for creating or updating a campus (id and tenantId are server-owned). */
export const CampusInputSchema = CampusSchema.omit({ id: true, tenantId: true });
export type CampusInput = z.infer<typeof CampusInputSchema>;

/** Editable academic calendar payload (id, tenantId and institutionId come from the route). */
export type CalendarInput = Omit<AcademicCalendar, "id" | "tenantId" | "institutionId">;

/** The first questions about a new academic year; its terms and holidays follow (NEX-787). */
export const NewAcademicYearSchema = z
  .object({
    academicYear: AcademicCalendarSchema.shape.academicYear,
    startsOn: AcademicCalendarSchema.shape.startsOn,
    endsOn: AcademicCalendarSchema.shape.endsOn,
    displayCalendar: AcademicCalendarSchema.shape.displayCalendar,
  })
  .refine((year) => year.endsOn >= year.startsOn, {
    path: ["endsOn"],
    message: "The year ends before it starts",
  });
export type NewAcademicYear = z.infer<typeof NewAcademicYearSchema>;

/** Updates the institution's locale, time zone, currency and weekend days (M01, L0 online-only). */
export function useUpdateLocaleSettings(institutionId: string | null = null) {
  const { client } = useServices();
  const { session } = useSession();
  const qc = useQueryClient();
  const path =
    institutionId === null
      ? "/locale-settings"
      : `/locale-settings?institutionId=${encodeURIComponent(institutionId)}`;

  return useMutation<LocaleSettings, Error, LocaleSettings>({
    mutationFn: (body) => client.send("PUT", path, body, LocaleSettingsSchema),
    onSuccess: async () => {
      if (!session) return;
      await Promise.all([
        qc.invalidateQueries({ queryKey: queryKeys.m01.localeSettings(session, institutionId) }),
        qc.invalidateQueries({ queryKey: queryKeys.m01.localeSettings(session, null) }),
        qc.invalidateQueries({ queryKey: queryKeys.m01.tenant(session) }),
      ]);
    },
  });
}

export interface SaveCampusVariables {
  readonly id?: string;
  readonly data: CampusInput;
}

/** Creates (`id` omitted) or updates (`id` set) a campus (M01, L0 online-only). */
export function useSaveCampus() {
  const { client } = useServices();
  const { session } = useSession();
  const qc = useQueryClient();

  return useMutation<Campus, Error, SaveCampusVariables>({
    mutationFn: ({ id, data }) =>
      id
        ? client.send("PUT", `/campuses/${encodeURIComponent(id)}`, data, CampusSchema)
        : client.send("POST", "/campuses", data, CampusSchema),
    onSuccess: async () => {
      if (!session) return;
      await Promise.all([
        qc.invalidateQueries({ queryKey: queryKeys.m01.tenant(session) }),
        qc.invalidateQueries({ queryKey: queryKeys.m01.readiness(session) }),
      ]);
    },
  });
}

export interface SaveCalendarVariables {
  /** `null` creates a new academic year. */
  readonly calendarId: string | null;
  readonly data: CalendarInput;
}

/** Creates or updates an academic year of an institution (M01, L0 online-only). */
export function useSaveCalendar(institutionId: string) {
  const { client } = useServices();
  const { session } = useSession();
  const qc = useQueryClient();

  return useMutation<AcademicCalendar, Error, SaveCalendarVariables>({
    mutationFn: ({ calendarId, data }) => {
      const path = institutionPath(institutionId, "calendars");
      return calendarId === null
        ? client.send("POST", path, data, AcademicCalendarSchema)
        : client.send(
            "PUT",
            `${path}/${encodeURIComponent(calendarId)}`,
            data,
            AcademicCalendarSchema,
          );
    },
    onSuccess: async () => {
      if (!session) return;
      await Promise.all([
        qc.invalidateQueries({ queryKey: queryKeys.m01.calendars(session, institutionId) }),
        qc.invalidateQueries({ queryKey: queryKeys.m01.readiness(session) }),
      ]);
    },
  });
}

/** Whether an institution is live, and what is ready for it; asked anew on every visit (NEX-792). */
export function useReadiness(institutionId: string, enabled: boolean) {
  const { client, scope } = useServices();
  return useQuery({
    queryKey: scope ? [...queryKeys.m01.readiness(scope), institutionId] : ["signed-out"],
    queryFn: ({ signal }) =>
      client.get(
        institutionPath(institutionId, "readiness"),
        InstitutionReadinessSchema,
        undefined,
        { signal },
      ),
    enabled: scope !== null && enabled,
    refetchOnMount: "always",
  });
}

/** The launch steps of an institution and the day each was signed off (NEX-817). */
export function useLaunch(institutionId: string) {
  const { client, scope } = useServices();
  return useQuery({
    queryKey: scope ? queryKeys.m01.launch(scope, institutionId) : ["signed-out"],
    queryFn: ({ signal }) =>
      client.get(institutionPath(institutionId, "launch"), InstitutionLaunchSchema, undefined, {
        signal,
      }),
    enabled: scope !== null,
    refetchOnMount: "always",
  });
}

/** Signs a launch step today, or takes the sign-off back. Needs a connection. */
export function useSignLaunchStep(institutionId: string) {
  const { client, scope } = useServices();
  const qc = useQueryClient();
  return useMutation<
    InstitutionLaunch,
    Error,
    { readonly step: LaunchStepKey; readonly signed: boolean }
  >({
    mutationFn: ({ step, signed }) =>
      client.send(
        "PUT",
        institutionPath(institutionId, `launch/${step}`),
        { signed },
        InstitutionLaunchSchema,
      ),
    onSuccess: (data) => {
      if (scope) qc.setQueryData(queryKeys.m01.launch(scope, institutionId), data);
    },
  });
}

/** Switches an institution live; there is no way back (D317). Needs a connection. */
export function useGoLive() {
  const { client } = useServices();
  const { session } = useSession();
  const qc = useQueryClient();

  return useMutation<InstitutionReadiness, Error, string>({
    mutationFn: (id) =>
      client.send("POST", institutionPath(id, "go-live"), {}, InstitutionReadinessSchema),
    onSuccess: async () => {
      if (!session) return;
      await qc.invalidateQueries({ queryKey: queryKeys.m01.readiness(session) });
    },
  });
}
