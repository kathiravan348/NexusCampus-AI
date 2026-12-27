import {
  LIST_IDS_MAX,
  type Person,
  type User,
  type UserSort,
  type UserStatus,
} from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import {
  usePeopleByIds,
  useRoleAssignments,
  useRoles,
  useUserPage,
  useUsersWithoutStaffProfile,
} from "@nexus/services";
import {
  Badge,
  Button,
  Checkbox,
  DataTable,
  EmptyState,
  Input,
  Select,
  type DataTableProps,
} from "@nexus/ui-core";
import { Search, UserPlus, Users } from "lucide-react";
import { useMemo, useState } from "react";
import { useRuntime } from "../../app/TenantRuntime";
import { useSettled } from "../../app/useSettled";
import { formatWhen, STATUS_KEY, STATUS_TONE } from "./accessShared";
import { InviteUserModal } from "./InviteUserModal";
import { UserDetail } from "./UserDetail";

export interface UserRow {
  readonly user: User;
  readonly person: Person | undefined;
  readonly name: string;
  readonly roleNames: string[];
}

export interface UsersTabProps {
  readonly canInvite: boolean;
  readonly canManageRoles: boolean;
  readonly online: boolean;
  readonly selfUserId: string;
}

const STATUSES: UserStatus[] = ["invited", "active", "suspended", "locked"];
const SORTS: readonly (readonly [UserSort, MessageKey])[] = [
  ["name", "m02.users.sort.name"],
  ["-lastSignIn", "m02.users.sort.newest"],
  ["lastSignIn", "m02.users.sort.oldest"],
];
/** What the tab asks for when it opens. */
export const FIRST_USERS = { sort: "name", page: 1, pageSize: 25 } as const;

/** Users list, one page at a time from the server (NEX-893): search, status filter, minors' contact masked per role (G-6), invite and detail. */
export function UsersTab({ canInvite, canManageRoles, online, selfUserId }: UsersTabProps) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<UserStatus | "">("");
  const [sort, setSort] = useState<UserSort>(FIRST_USERS.sort);
  const [page, setPage] = useState<number>(FIRST_USERS.page);
  const [pageSize, setPageSize] = useState<number>(FIRST_USERS.pageSize);
  const missing = useUsersWithoutStaffProfile(canInvite);
  const [onlyMissing, setOnlyMissing] = useState(false);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [openUserId, setOpenUserId] = useState<string | null>(null);

  const search = useSettled(query.trim());
  const users = useUserPage({
    sort,
    ...(status ? { status } : {}),
    ...(search ? { search } : {}),
    page,
    pageSize,
  });
  const listed = onlyMissing ? missing : users;
  const shown = useMemo(() => listed.data?.items ?? [], [listed.data]);
  const people = usePeopleByIds(shown.map((user) => user.personId));
  const roles = useRoles(canManageRoles);
  const assignments = useRoleAssignments(
    shown.slice(0, LIST_IDS_MAX).map((user) => user.id),
    canManageRoles,
  );
  const rows = useMemo<UserRow[]>(() => {
    const roleName = new Map(roles.data?.items.map((r) => [r.id, r.name]));
    return shown.map((user) => {
      const person = people.byId.get(user.personId);
      const roleNames = (assignments.data?.items ?? [])
        .filter((a) => a.userId === user.id)
        .map((a) => roleName.get(a.roleId) ?? a.roleId);
      return {
        user,
        person,
        name: person?.preferredName ?? person?.legalName ?? user.email,
        roleNames: [...new Set(roleNames)],
      };
    });
  }, [shown, people.byId, roles.data, assignments.data]);

  // The short list of accounts without a staff profile is here as a whole; the server has narrowed the long one.
  const visible = rows.filter((row) => {
    if (!onlyMissing) return true;
    const q = query.trim().toLowerCase();
    const matches =
      !q || row.name.toLowerCase().includes(q) || row.user.email.toLowerCase().includes(q);
    return matches && (status === "" || row.user.status === status);
  });

  const columns = useMemo<DataTableProps<UserRow>["columns"]>(
    () => [
      {
        id: "name",
        accessorFn: (row) => row.name,
        enableSorting: onlyMissing,
        header: t("m02.users.colName"),
        meta: { primary: true },
        cell: ({ row }) =>
          canManageRoles ? (
            <button
              type="button"
              className="font-medium text-brand-primary-text hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary rounded-xs"
              onClick={() => setOpenUserId(row.original.user.id)}
            >
              {row.original.name}
            </button>
          ) : (
            <span className="font-medium">{row.original.name}</span>
          ),
      },
      {
        id: "contact",
        header: t("m02.users.colContact"),
        enableSorting: false,
        cell: ({ row }) => {
          const p = row.original.person;
          if (p?.isMinor && p.email === null) {
            return <Badge tone="warning">{t("common.restricted")}</Badge>;
          }
          return <span className="text-text-secondary">{p?.email ?? row.original.user.email}</span>;
        },
      },
      ...(canManageRoles
        ? [
            {
              id: "roles",
              header: t("m02.users.colRoles"),
              enableSorting: false,
              cell: ({ row }) => row.original.roleNames.join(", ") || "—",
            } satisfies DataTableProps<UserRow>["columns"][number],
          ]
        : []),
      {
        id: "status",
        accessorFn: (row) => row.user.status,
        enableSorting: onlyMissing,
        header: t("m02.users.colStatus"),
        cell: ({ row }) => (
          <Badge tone={STATUS_TONE[row.original.user.status]}>
            {t(STATUS_KEY[row.original.user.status])}
          </Badge>
        ),
      },
      {
        id: "lastSignIn",
        accessorFn: (row) => row.user.lastSignInAt ?? "",
        enableSorting: onlyMissing,
        header: t("m02.users.colLastSignIn"),
        cell: ({ row }) =>
          row.original.user.lastSignInAt ? (
            <span className="font-mono text-number-sm tabular-nums">
              {formatWhen(row.original.user.lastSignInAt, locale, timeZone)}
            </span>
          ) : (
            t("m02.users.never")
          ),
      },
    ],
    [t, canManageRoles, locale, timeZone, onlyMissing],
  );

  const failed = listed.isError || people.isError;
  const openRow = rows.find((r) => r.user.id === openUserId) ?? null;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <Input
          type="search"
          label={t("common.search")}
          leading={<Search className="h-4 w-4" aria-hidden="true" />}
          value={query}
          maxLength={100}
          autoComplete="off"
          onChange={(e) => {
            setQuery(e.target.value);
            setPage(1);
          }}
          containerClassName="w-full sm:w-72"
        />
        <Select
          label={t("m02.users.statusFilter")}
          options={[
            { value: "", label: t("m02.users.statusAll") },
            ...STATUSES.map((s) => ({ value: s, label: t(STATUS_KEY[s]) })),
          ]}
          value={status}
          onChange={(e) => {
            setStatus(e.target.value as UserStatus | "");
            setPage(1);
          }}
          containerClassName="w-full sm:w-48"
        />
        {!onlyMissing && (
          <Select
            label={t("m02.users.sortLabel")}
            options={SORTS.map(([value, key]) => ({ value, label: t(key) }))}
            value={sort}
            onChange={(e) => {
              setSort(e.target.value as UserSort);
              setPage(1);
            }}
            containerClassName="w-full sm:w-48"
          />
        )}
        {canInvite && (
          <Checkbox
            label={t("m02.staff.filter")}
            checked={onlyMissing}
            onCheckedChange={(checked) => {
              setOnlyMissing(checked === true);
              setOpenUserId(null); // someone who just got a profile left this list, window included
            }}
          />
        )}
        {canInvite && (
          <Button className="sm:ms-auto" onClick={() => setInviteOpen(true)} disabled={!online}>
            <UserPlus className="h-4 w-4" aria-hidden="true" />
            {t("m02.users.invite")}
          </Button>
        )}
      </div>

      <DataTable
        caption={t("m02.users.caption")}
        columns={columns}
        data={visible}
        getRowId={(row) => row.user.id}
        loading={listed.isPending || people.isLoading}
        {...(onlyMissing
          ? {}
          : {
              pagination: { page, pageSize, total: users.data?.total ?? 0 },
              onPageChange: setPage,
              onPageSizeChange: (size: number) => {
                setPageSize(size);
                setPage(1);
              },
              pageSizes: [25, 50, 100],
            })}
        error={
          failed ? (
            <EmptyState
              tone="error"
              title={t("m02.access.error")}
              action={
                <Button variant="secondary" onClick={() => void listed.refetch()}>
                  {t("common.retry")}
                </Button>
              }
            />
          ) : undefined
        }
        emptyState={
          <EmptyState icon={<Users className="h-6 w-6" />} title={t("m02.users.empty")} />
        }
      />

      {canInvite && (
        <InviteUserModal open={inviteOpen} onOpenChange={setInviteOpen} online={online} />
      )}
      {openRow && (
        <UserDetail
          row={openRow}
          online={online}
          isSelf={openRow.user.id === selfUserId}
          needsStaffProfile={missing.data?.items.some((u) => u.id === openRow.user.id) ?? false}
          onClose={() => setOpenUserId(null)}
        />
      )}
    </div>
  );
}
