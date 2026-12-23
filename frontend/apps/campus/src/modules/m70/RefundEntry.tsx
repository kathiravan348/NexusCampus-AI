import { RefundEntryInputSchema, type Donation, type LedgerAccount } from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import { useLedgerAccounts, usePostRefundEntry, useTenant } from "@nexus/services";
import { TimeQueryState } from "../m49/StaffPicker";
import { useM70Permission } from "./actionError";
import { WriteDialog, WriteForm } from "./DialogFooter";

/** The ledger entry of a refund. Posting needs the accounting right as well as the gift right (D281). */
export function RefundEntry({ donation }: { donation: Donation }) {
  const t = useText();
  const accounting = useM70Permission("m19.accounts.manage");
  if (donation.refundedAt === null) return null;
  return (
    <div className="flex flex-wrap items-center gap-3">
      <p className="text-body-sm text-text-secondary">
        {t(
          donation.refundEntryId === null ? "m70.refundEntry.notPosted" : "m70.refundEntry.posted",
        )}
      </p>
      {donation.refundEntryId === null && accounting && (
        <WriteDialog permission="m70.donation.manage" label="m70.refundEntry.post">
          {(close) => <EntryForm donationId={donation.id} close={close} />}
        </WriteDialog>
      )}
    </div>
  );
}

function EntryForm({
  donationId,
  close,
}: {
  donationId: string;
  close: (saved?: boolean) => void;
}) {
  const t = useText();
  const post = usePostRefundEntry();
  const accounts = useLedgerAccounts();
  const institutions = useTenant().data?.institutions ?? [];
  if (!accounts.data) return <TimeQueryState query={accounts} />;

  const active = accounts.data.items.filter((row) => row.active);
  const several = new Set(active.map((row) => row.institutionId)).size > 1;
  const names = new Map(institutions.map((row) => [row.id, row.name]));
  const options = (kinds: readonly LedgerAccount["kind"][]) => [
    { value: "", label: t("m70.refundEntry.choose") },
    ...active
      .filter((row) => kinds.includes(row.kind))
      .map((row) => {
        const label = `${row.code} · ${row.name}`;
        const institution = names.get(row.institutionId);
        return {
          value: row.id,
          label: several && institution ? `${label} · ${institution}` : label,
        };
      }),
  ];
  return (
    <WriteForm
      close={close}
      note="m70.refundEntry.note"
      submitKey="m70.refundEntry.post"
      fields={[
        {
          name: "incomeAccountId",
          label: "m70.refundEntry.bookedTo",
          options: options(["income", "equity", "liability"]),
        },
        {
          name: "paidFromAccountId",
          label: "m70.refundEntry.paidFrom",
          options: options(["asset"]),
        },
      ]}
      parse={(values) => RefundEntryInputSchema.safeParse(values)}
      save={(input) => post.mutateAsync({ donationId, input })}
    />
  );
}
