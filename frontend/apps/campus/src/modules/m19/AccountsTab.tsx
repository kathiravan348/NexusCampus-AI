import type { Institution, LedgerAccount } from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import { Badge, Button, EmptyState } from "@nexus/ui-core";
import { useState } from "react";
import { AccountDialog } from "./AccountDialog";

interface Props {
  readonly accounts: readonly LedgerAccount[];
  /** Institutions whose books the viewer may set up; none hides the buttons. */
  readonly institutions?: readonly Institution[];
  readonly online?: boolean;
}

export function AccountsTab({ accounts, institutions = [], online = true }: Props) {
  const t = useText();
  const [open, setOpen] = useState<{ readonly account: LedgerAccount | null } | null>(null);
  const canManage = institutions.length > 0;
  const byId = new Set(accounts.map((item) => item.id));
  const children = new Map<string | null, LedgerAccount[]>();
  for (const item of accounts) {
    const parent = item.parentId && byId.has(item.parentId) ? item.parentId : null;
    const items = children.get(parent) ?? [];
    items.push(item);
    children.set(parent, items);
  }
  const renderList = (parent: string | null): React.ReactNode => {
    const nodes = children.get(parent);
    if (!nodes) return null;
    return (
      <ul className={parent === null ? "space-y-2" : "mt-2 space-y-2 ps-3 md:ps-5"}>
        {nodes
          .sort((a, b) => a.code.localeCompare(b.code))
          .map((item) => (
            <li key={item.id}>
              <div className="flex flex-col gap-2 rounded-md border border-border-default bg-bg-raised p-3 md:flex-row md:items-center">
                <span className="text-body font-semibold break-words">
                  {item.code} — {item.name}
                </span>
                <span className="text-body-sm text-text-secondary">
                  {t(`m19.kind.${item.kind}`)}
                </span>
                {canManage && (
                  <Button
                    size="sm"
                    variant="secondary"
                    className="min-h-11 self-start md:order-last md:ms-auto"
                    disabled={!online}
                    aria-label={t("m19.accounts.editNamed", { name: item.name })}
                    onClick={() => setOpen({ account: item })}
                  >
                    {t("common.edit")}
                  </Button>
                )}
                {!item.active && (
                  <div>
                    <Badge tone="neutral">{t("common.inactive")}</Badge>
                  </div>
                )}
              </div>
              {renderList(item.id)}
            </li>
          ))}
      </ul>
    );
  };
  return (
    <div className="space-y-3">
      {canManage && (
        <div className="flex justify-end">
          <Button disabled={!online} onClick={() => setOpen({ account: null })}>
            {t("m19.accounts.add")}
          </Button>
        </div>
      )}
      {accounts.length === 0 ? <EmptyState title={t("m19.accounts.empty")} /> : renderList(null)}
      {open && (
        <AccountDialog
          account={open.account}
          accounts={accounts}
          institutions={institutions}
          online={online}
          onClose={() => setOpen(null)}
        />
      )}
    </div>
  );
}
