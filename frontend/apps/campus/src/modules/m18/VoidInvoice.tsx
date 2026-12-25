import type { FeeInvoice } from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import { useVoidFeeInvoice } from "@nexus/services";
import { ActionResult, ConfirmButton, useOnlineAction } from "../../app/OnlineAction";

/** Takes back a wrong invoice that nobody has paid for (NEX-807). */
export function VoidInvoice({ invoice }: { readonly invoice: FeeInvoice }) {
  const t = useText();
  const action = useOnlineAction();
  const voidInvoice = useVoidFeeInvoice();
  if (invoice.paid > 0 || !["draft", "issued", "paid"].includes(invoice.status)) return null;
  return (
    <div className="space-y-2">
      <ConfirmButton
        action={action}
        danger
        label={t("m18.void.button")}
        title={t("m18.void.title", { number: invoice.invoiceNumber })}
        description={t("m18.void.text")}
        onConfirm={() => action.run(() => voidInvoice.mutateAsync(invoice.id), "m18.void.done")}
      />
      <ActionResult action={action} />
    </div>
  );
}
