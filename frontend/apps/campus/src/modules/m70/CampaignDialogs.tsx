import {
  CampaignInputSchema,
  CampaignStatusInputSchema,
  EndowmentFundInputSchema,
  EndowmentFundPatchSchema,
  type Campaign,
  type EndowmentFund,
} from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import {
  useAddCampaign,
  useUpdateCampaign,
  useSetCampaignStatus,
  useAddEndowmentFund,
  useUpdateEndowmentFund,
} from "@nexus/services";
import { minor, minorFactor, useM70Permission } from "./actionError";
import { WriteDialog, WriteForm } from "./DialogFooter";

export function FundDialog({ fund }: { fund?: EndowmentFund }) {
  const t = useText();
  const add = useAddEndowmentFund();
  const update = useUpdateEndowmentFund();
  return (
    <WriteDialog
      permission="m70.donation.manage"
      label={fund ? "m70.action.edit" : "m70.action.addFund"}
    >
      {(close) => (
        <WriteForm
          close={close}
          fields={[
            { name: "name", label: "m70.field.name", initial: fund?.name },
            { name: "purpose", label: "m70.field.purpose", initial: fund?.purpose },
            ...(!fund
              ? [
                  { name: "currency", label: "m70.field.currency" as const },
                  { name: "corpus", label: "m70.field.corpus" as const, initial: "0" },
                  {
                    name: "restricted",
                    label: "m70.fundraising.restricted" as const,
                    initial: "false",
                    options: [
                      { value: "false", label: t("m70.field.no") },
                      { value: "true", label: t("m70.field.yes") },
                    ],
                  },
                ]
              : []),
          ]}
          parse={(values) =>
            EndowmentFundInputSchema.safeParse({
              name: values["name"],
              purpose: values["purpose"],
              currency: fund?.currency ?? values["currency"]?.toUpperCase(),
              corpus: fund?.corpus ?? minor(values["corpus"] ?? "", values["currency"] ?? ""),
              restricted: fund?.restricted ?? values["restricted"] === "true",
            })
          }
          save={(input) =>
            fund
              ? update.mutateAsync({
                  fundId: fund.id,
                  input: EndowmentFundPatchSchema.parse({
                    name: input.name,
                    purpose: input.purpose,
                  }),
                })
              : add.mutateAsync(input)
          }
        />
      )}
    </WriteDialog>
  );
}

export function CampaignDialog({
  campaign,
  funds,
}: {
  campaign?: Campaign;
  funds: readonly EndowmentFund[];
}) {
  const t = useText();
  const add = useAddCampaign();
  const update = useUpdateCampaign();
  const status = useSetCampaignStatus();
  const allowed = useM70Permission("m70.donation.manage");
  if (!allowed) return null;

  return (
    <div className="flex flex-wrap gap-2">
      {(!campaign || campaign.status === "draft") && (
        <WriteDialog
          permission="m70.donation.manage"
          label={campaign ? "m70.action.edit" : "m70.action.addCampaign"}
        >
          {(close) => (
            <WriteForm
              close={close}
              fields={[
                { name: "title", label: "m70.field.title", initial: campaign?.title },
                {
                  name: "fundId",
                  label: "m70.field.fund",
                  initial: campaign?.fundId ?? "",
                  options: [
                    { value: "", label: t("m70.fundraising.generalFund") },
                    ...funds.map((fund) => ({ value: fund.id, label: fund.name })),
                  ],
                },
                ...(!campaign ? [{ name: "currency", label: "m70.field.currency" as const }] : []),
                {
                  name: "goal",
                  label: "m70.field.goal",
                  initial: campaign ? String(campaign.goal / minorFactor(campaign.currency)) : "",
                },
                {
                  name: "startsOn",
                  label: "m70.field.startsOn",
                  type: "date",
                  initial: campaign?.startsOn,
                },
                {
                  name: "endsOn",
                  label: "m70.field.endsOn",
                  type: "date",
                  initial: campaign?.endsOn,
                },
              ]}
              parse={(values) => {
                const currency = campaign?.currency ?? values["currency"]?.toUpperCase() ?? "";
                return CampaignInputSchema.safeParse({
                  title: values["title"],
                  fundId: values["fundId"] || null,
                  currency,
                  goal: minor(values["goal"] ?? "", currency),
                  startsOn: values["startsOn"],
                  endsOn: values["endsOn"],
                });
              }}
              save={(input) => {
                if (!campaign) return add.mutateAsync(input);
                const { title, fundId, goal, startsOn, endsOn } = input;
                return update.mutateAsync({
                  campaignId: campaign.id,
                  input: { title, fundId, goal, startsOn, endsOn },
                });
              }}
            />
          )}
        </WriteDialog>
      )}
      {campaign && campaign.status !== "closed" && (
        <WriteDialog
          permission="m70.donation.manage"
          label={campaign.status === "draft" ? "m70.action.makeLive" : "m70.action.closeCampaign"}
        >
          {(close) => (
            <WriteForm
              close={close}
              submitKey="m70.action.confirm"
              note="m70.action.confirmStatus"
              parse={() =>
                CampaignStatusInputSchema.safeParse({
                  status: campaign.status === "draft" ? "live" : "closed",
                })
              }
              save={(input) => status.mutateAsync({ campaignId: campaign.id, input })}
            />
          )}
        </WriteDialog>
      )}
    </div>
  );
}
