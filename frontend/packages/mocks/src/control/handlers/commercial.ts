import {
  AccountContactSchema,
  AccountNoteSchema,
  AccountSchema,
  CatalogueItemSchema,
  CommissionSchema,
  ContractSchema,
  CreditNoteSchema,
  DealRegistrationSchema,
  DunningStateSchema,
  InvoiceSchema,
  OpportunitySchema,
  PartnerSchema,
  PaymentSchema,
  QuoteSchema,
  SubscriptionSchema,
  UsageRecordSchema,
  type UsageRecord,
} from "@nexus/contracts";
import type { HttpHandler } from "msw";
import { ApiFailure } from "../../context";
import { controlDb } from "../db";
import { resourceHandlers as res } from "../route";

/** `month=latest`: the newest record of each count; `month=YYYY-MM`: the periods that began in that month. */
function usageOfMonth(rows: readonly UsageRecord[], url: URL): readonly UsageRecord[] {
  const month = url.searchParams.get("month")?.trim();
  if (!month) return rows;
  if (month !== "latest") {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new ApiFailure("invalid_request");
    return rows.filter((u) => u.periodStart.startsWith(month));
  }
  const same = (a: UsageRecord, b: UsageRecord) =>
    a.accountId === b.accountId &&
    a.metric === b.metric &&
    a.tenantId === b.tenantId &&
    a.deploymentId === b.deploymentId;
  return rows.filter((u) => !rows.some((o) => same(o, u) && o.periodStart > u.periodStart));
}

/** Accounts & CRM (P01), pricing (P02), billing (P03), usage (P11), partners (P12) — reads. */
export const commercialHandlers: HttpHandler[] = [
  ...res({
    path: "accounts",
    schema: AccountSchema,
    rows: () => controlDb.accounts,
    permission: "ctl.account.read",
    filters: ["stage", "deliveryModel", "partnerId", "region"],
    key: "id",
  }),
  ...res({
    path: "contacts",
    schema: AccountContactSchema,
    rows: () => controlDb.contacts,
    permission: "ctl.account.read",
    filters: ["accountId", "kind"],
  }),
  ...res({
    path: "opportunities",
    schema: OpportunitySchema,
    rows: () => controlDb.opportunities,
    permission: "ctl.account.read",
    filters: ["accountId", "stage"],
    key: "id",
  }),
  ...res({
    path: "notes",
    schema: AccountNoteSchema,
    rows: () => controlDb.notes,
    permission: "ctl.account.read",
    filters: ["accountId"],
  }),
  ...res({
    path: "contracts",
    schema: ContractSchema,
    rows: () => controlDb.contracts,
    permission: "ctl.account.read",
    filters: ["accountId", "kind", "status"],
    key: "id",
  }),
  ...res({
    path: "catalogue",
    schema: CatalogueItemSchema,
    rows: () => controlDb.catalogue,
    permission: "ctl.quote.read",
    filters: ["kind"],
    key: "id",
  }),
  ...res({
    path: "quotes",
    schema: QuoteSchema,
    rows: () => controlDb.quotes,
    permission: "ctl.quote.read",
    filters: ["accountId", "status"],
    key: "id",
  }),
  ...res({
    path: "subscriptions",
    schema: SubscriptionSchema,
    rows: () => controlDb.subscriptions,
    permission: "ctl.billing.read",
    filters: ["accountId", "status"],
    key: "id",
  }),
  ...res({
    path: "invoices",
    schema: InvoiceSchema,
    rows: () => controlDb.invoices,
    permission: "ctl.billing.read",
    newestBy: "issueDate",
    filters: ["accountId", "status"],
    key: "id",
  }),
  ...res({
    path: "payments",
    schema: PaymentSchema,
    rows: () => controlDb.payments,
    permission: "ctl.billing.read",
    newestBy: "createdAt",
    filters: ["invoiceId", "status"],
  }),
  ...res({
    path: "credit-notes",
    schema: CreditNoteSchema,
    rows: () => controlDb.creditNotes,
    permission: "ctl.billing.read",
    filters: ["invoiceId"],
  }),
  ...res({
    path: "dunning",
    schema: DunningStateSchema,
    rows: () => controlDb.dunning,
    permission: "ctl.billing.read",
    filters: ["stage"],
    key: "accountId",
  }),
  ...res({
    path: "usage",
    schema: UsageRecordSchema,
    rows: () => controlDb.usage,
    permission: "ctl.usage.read",
    newestBy: "periodStart",
    narrow: usageOfMonth,
    filters: ["accountId", "metric", "tenantId", "deploymentId"],
  }),
  ...res({
    path: "partners",
    schema: PartnerSchema,
    rows: () => controlDb.partners,
    permission: "ctl.partner.read",
    key: "id",
  }),
  ...res({
    path: "deals",
    schema: DealRegistrationSchema,
    rows: () => controlDb.deals,
    permission: "ctl.deal.read",
    filters: ["partnerId", "accountId", "status"],
  }),
  ...res({
    path: "commissions",
    schema: CommissionSchema,
    rows: () => controlDb.commissions,
    permission: "ctl.partner.read",
    filters: ["partnerId", "status"],
  }),
];
