import {
  OfflineDonationInputSchema,
  type Alumnus,
  type Campaign,
  type Donation,
  type EndowmentFund,
} from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import { useRecordDonation, useRefundDonation } from "@nexus/services";
import { camel } from "../m38/SupportPlanList";
import { minor, utc } from "./actionError";
import { WriteDialog, WriteForm } from "./DialogFooter";

export function DonationDialog({
  alumni,
  campaigns,
  funds,
}: {
  alumni: readonly Alumnus[];
  campaigns: readonly Campaign[];
  funds: readonly EndowmentFund[];
}) {
  const t = useText();
  const record = useRecordDonation();
  const none = { value: "", label: t("m70.common.none") };
  return (
    <WriteDialog permission="m70.donation.manage" label="m70.action.recordGift">
      {(close) => (
        <WriteForm
          close={close}
          fields={[
            {
              name: "alumnusId",
              label: "m70.field.alumnus",
              options: [none, ...alumni.map((a) => ({ value: a.id, label: a.name }))],
            },
            { name: "donorName", label: "m70.field.donorName" },
            {
              name: "campaignId",
              label: "m70.filter.campaign",
              options: [
                none,
                ...campaigns
                  .filter((c) => c.status === "live")
                  .map((c) => ({
                    value: c.id,
                    label: c.title,
                  })),
              ],
            },
            {
              name: "fundId",
              label: "m70.field.fund",
              options: [none, ...funds.map((f) => ({ value: f.id, label: f.name }))],
            },
            { name: "amount", label: "m70.field.amount" },
            { name: "currency", label: "m70.field.currency" },
            {
              name: "method",
              label: "m70.filter.method",
              initial: "cash",
              options: OfflineDonationInputSchema.shape.method.options.map((value) => ({
                value,
                label: t(`m70.donation.method.${camel(value)}`),
              })),
            },
            {
              name: "anonymous",
              label: "m70.donation.anonymous",
              initial: "false",
              options: [
                { value: "false", label: t("m70.field.no") },
                { value: "true", label: t("m70.field.yes") },
              ],
            },
            { name: "receiptNumber", label: "m70.field.receiptNumber" },
            { name: "receivedAt", label: "m70.field.receivedOn", type: "date" },
          ]}
          parse={(values) => {
            const currency = values["currency"]?.toUpperCase() ?? "";
            return OfflineDonationInputSchema.safeParse({
              alumnusId: values["alumnusId"] || null,
              donorName: values["donorName"]?.trim() || null,
              campaignId: values["campaignId"] || null,
              fundId: values["fundId"] || null,
              amount: minor(values["amount"] ?? "", currency),
              currency,
              method: values["method"],
              anonymous: values["anonymous"] === "true",
              receiptNumber: values["receiptNumber"]?.trim() || null,
              receivedAt: utc((values["receivedAt"] ?? "") + "T00:00"),
            });
          }}
          save={(input) => record.mutateAsync(input)}
        />
      )}
    </WriteDialog>
  );
}

export function RefundDialog({ donation }: { donation: Donation }) {
  const refund = useRefundDonation();
  if (donation.refundedAt) return null;

  return (
    <WriteDialog permission="m70.donation.manage" label="m70.action.refund">
      {(close) => (
        <WriteForm
          close={close}
          submitKey="m70.action.confirm"
          note="m70.action.confirmRefund"
          parse={() => ({ success: true, data: { donationId: donation.id } })}
          save={(input) => refund.mutateAsync(input)}
        />
      )}
    </WriteDialog>
  );
}
