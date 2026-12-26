## Permissions and module switches (`0004_rbac_entitlements`, V-1)

| Table | Key columns | Rules |
|---|---|---|
| `permissions` | `code`, `module_id`, `sensitive`, `description_key` | Global catalogue (no tenant); `code` = `<module>.<resource>.<action>`, in its module. App: read only. Equals `nexus.core.permissions.CATALOGUE` and the mocks (parity test) |
| `roles` | `id`, `tenant_id`, `name`, `system`, `allowed_scope_kinds[]` | **System roles are read-only** for `nexus_app` (trigger), custom roles editable (NEX-048) |
| `role_permissions` | `role_id`, `permission_code`, `tenant_id` | Role in the same tenant; permission must exist in the catalogue |
| `role_assignments` | `id`, `tenant_id`, `user_id`, `role_id`, `scope_kind`, `scope_target_id`, `academic_year_id`, `effective_from`, `effective_to`, `granted_by` | Scope group / institution / campus / department / class / own (`target` null iff `own`); only assignments in force today grant anything (D25) |
| `entitlements` | `tenant_id`, `module_id`, `enabled`, `source`, `expires_at` | Module switch: off, expired or missing = `403 module_disabled`; core modules always on; trials need `expires_at`. App: read + switch (NEX-055) |

Migration `0178_stage9_access` adds sensitive permissions `m52.attendance.take`, `m52.leader.mark` and
`m80.reader.supervise`. Role sync grants them to Owner and Administrator only among built-in roles.
They do not grant general boarding or device management access. Provider grants and API clients exclude all three.

Migration `0202_cameras_access` adds `m92.cameras.read`, `m92.cameras.manage`, `m92.viewers.manage` and `m92.viewings.read`,
all sensitive, for Owner and Administrator, and puts M92 into the plan `pln-enterprise`. It switches nothing on. None of
the four lets its holder watch a camera (D346).

Every endpoint is guarded by `nexus.core.permissions.require(permission, module)`: module switch first, then the
permission in some scope; services narrow to the scopes with `Grants.allows` / `Grants.scopes`. A route-walk test
fails any non-public endpoint without a guard.

**Built-in roles (NEX-784, D285).** Owner, Administrator, Teacher, Guardian and Learner are part of the release:
`provisioning/system_roles.json` lists their scopes and rights and is exported from the frozen mocks. Provisioning uses
it for a new institution. `nexus-sync-roles` runs after the migrations of every install and upgrade and makes the
built-in roles of every institution equal to that list: it adds missing roles and rights and removes rights that are not
in the list, one transaction and at most one `m02.roles.synced` audit entry per institution. Custom roles, assignments
and module switches are not touched. A migration that adds permissions therefore needs no role rows of its own.

**Plans and everyday modules (NEX-818, D327).** `provisioning/plans.py` holds the plans of the release and `ALWAYS_ON`, the
modules a year needs (M01–M09, M12–M28, M83, M84, M86). `nexus-sync-roles` adds a missing plan and missing everyday modules;
it never changes a plan or a switch that exists. The other modules of the plan start switched off, except those of the
institution type's profile. A self-hosted site creates its institution with `nexus-first-institution`.
