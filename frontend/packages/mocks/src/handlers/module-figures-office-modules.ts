import type { HomeFigure } from "@nexus/contracts";
import { mockDb } from "../db";
import {
  daysBefore,
  figure,
  rows,
  type Ctx,
  type Dashboard,
  type FigureSource,
  type Found,
} from "./figures-parts";
import { allowedAt } from "./m02Granting";
import { visibleRequests } from "./m63";
import { count } from "./module-figures-core";

/** The backend's `m28/module_office.py`: HR, payroll, staff time, stock, purchasing and the service desk. */
const CONTRACT_DAYS = 30;
const PAY_DAYS = 7;
type Find = FigureSource["find"];

/** Staff profiles at a place of the right. */
const staffAt = (ctx: Ctx, right: string): ReadonlySet<string> =>
  new Set(
    rows(ctx, mockDb.roleProfiles)
      .filter((row) => row.kind === "staff")
      .filter((row) => allowedAt(ctx.viewer, right, row.institutionId, row.campusId))
      .map((row) => row.id),
  );
const wholeAt = (ctx: Ctx, right: string, institutionId: string) =>
  allowedAt(ctx.viewer, right, institutionId, null);

/** Rows that know only their institution: no number for a right at one campus, never a wrong 0. */
const whole =
  (find: (ctx: Ctx, right: string) => Found): Find =>
  (ctx, right) =>
    rows(ctx, mockDb.institutions).some((row) => wholeAt(ctx, right, row.id))
      ? find(ctx, right)
      : null;

function employments(ctx: Ctx, right: string) {
  const here = staffAt(ctx, right);
  return rows(ctx, mockDb.staffEmployments).filter((row) => here.has(row.staffProfileId));
}

const staffActive: Find = (ctx, right) =>
  count(
    employments(ctx, right).filter((row) => row.status === "active" || row.status === "on_notice"),
  );

const contractsEnding: Find = (ctx, right) => {
  const until = daysBefore(ctx.today, -CONTRACT_DAYS);
  return count(
    employments(ctx, right).filter(
      ({ status, endDate }) =>
        status !== "left" && endDate !== null && endDate >= ctx.today && endDate <= until,
    ),
  );
};

const positionsOpen: Find = (ctx, right) =>
  count(
    rows(ctx, mockDb.positions).filter(
      (row) =>
        row.status === "open" &&
        row.filledCount < row.headcount &&
        allowedAt(ctx.viewer, right, row.institutionId, row.campusId),
    ),
  );

const joiningTasks: Find = (ctx, right) => {
  const current = new Set(
    employments(ctx, right)
      .filter((row) => row.status !== "left")
      .map((row) => row.id),
  );
  return count(
    rows(ctx, mockDb.onboardingTasks).filter(
      (row) => row.doneAt === null && current.has(row.staffEmploymentId),
    ),
  );
};

const payRuns = (...status: readonly string[]): Find =>
  whole((ctx, right) =>
    count(
      rows(ctx, mockDb.payRuns).filter(
        (row) => status.includes(row.status) && wholeAt(ctx, right, row.institutionId),
      ),
    ),
  );

const leaveToDecide: Find = (ctx, right) => {
  const here = staffAt(ctx, right);
  return count(
    rows(ctx, mockDb.staffLeaveRequests).filter(
      (row) => row.status === "pending" && here.has(row.staffProfileId),
    ),
  );
};

const staffOnLeave: Find = (ctx, right) => {
  const here = staffAt(ctx, right);
  const away = rows(ctx, mockDb.staffLeaveRequests).filter(
    (row) =>
      row.status === "approved" &&
      row.from <= ctx.today &&
      row.to >= ctx.today &&
      here.has(row.staffProfileId),
  );
  return { value: new Set(away.map((row) => row.staffProfileId)).size };
};

const staffAbsent: Find = (ctx, right) => {
  const here = staffAt(ctx, right);
  return count(
    rows(ctx, mockDb.staffAttendanceDays).filter(
      (row) => row.date === ctx.today && row.status === "absent" && here.has(row.staffProfileId),
    ),
  );
};

const stock = (empty: boolean): Find =>
  whole((ctx, right) => {
    const stores = new Set(
      rows(ctx, mockDb.inventoryStores)
        .filter((row) => row.active && wholeAt(ctx, right, row.institutionId))
        .map((row) => row.id),
    );
    const reorder = new Map(
      rows(ctx, mockDb.stockItems)
        .filter((row) => row.active)
        .map((row) => [row.id, row.reorderLevel]),
    );
    return count(
      rows(ctx, mockDb.stockLevels).filter((row) => {
        const level = reorder.get(row.stockItemId);
        if (level === undefined || !stores.has(row.storeId)) return false;
        return empty ? row.onHand === 0 : row.onHand < level;
      }),
    );
  });

const assetsRepair = whole((ctx, right) =>
  count(
    rows(ctx, mockDb.assets).filter(
      (row) => row.status === "under_repair" && wholeAt(ctx, right, row.institutionId),
    ),
  ),
);

const requestsToDecide = whole((ctx, right) =>
  count(
    rows(ctx, mockDb.purchaseRequisitions).filter(
      (row) => row.status === "submitted" && wholeAt(ctx, right, row.institutionId),
    ),
  ),
);

const orders = (ctx: Ctx, right: string) =>
  rows(ctx, mockDb.purchaseOrders).filter((row) => wholeAt(ctx, right, row.institutionId));

const ordersWaiting = whole((ctx, right) =>
  count(
    orders(ctx, right).filter(
      (row) => row.status === "issued" || row.status === "partially_received",
    ),
  ),
);

function invoices(ctx: Ctx, right: string) {
  const here = new Set(orders(ctx, right).map((row) => row.id));
  return rows(ctx, mockDb.vendorInvoices).filter((row) => here.has(row.purchaseOrderId));
}

const invoicesToCheck = whole((ctx, right) =>
  count(
    invoices(ctx, right).filter((row) => row.status === "received" || row.status === "mismatch"),
  ),
);

const invoicesToPay = whole((ctx, right) => {
  const until = daysBefore(ctx.today, -PAY_DAYS);
  return count(
    invoices(ctx, right).filter(
      (row) => (row.status === "matched" || row.status === "approved") && row.dueDate <= until,
    ),
  );
});

/** The list of M63, without grievances against the viewer; services of other places do not count. */
function tickets(ctx: Ctx, right: string) {
  const elsewhere = new Set(
    rows(ctx, mockDb.serviceCatalogueItems)
      .filter((row) => row.institutionId !== null && !wholeAt(ctx, right, row.institutionId))
      .map((row) => row.id),
  );
  return visibleRequests(ctx.viewer).filter(
    (row) =>
      ["open", "in_progress", "waiting"].includes(row.status) &&
      (row.catalogueItemId === null || !elsewhere.has(row.catalogueItemId)),
  );
}

const from =
  (moduleId: HomeFigure["moduleId"], href: string) =>
  (code: HomeFigure["code"], right: string, find: Find): FigureSource =>
    figure(code, moduleId, right, "count", href, find);

const [hr, payroll, time] = [
  from("M47", "/people/hr"),
  from("M48", "/people/payroll"),
  from("M49", "/people/time"),
];
const [store, buying, desk] = [
  from("M57", "/operations/inventory"),
  from("M58", "/operations/procurement"),
  from("M63", "/operations/service-desk"),
];
const STAFF_READ = "m47.staff.read";
const PAYROLL_READ = "m48.payroll.read";
const LEAVE_APPROVE = "m49.leave.approve";
const STOCK_READ = "m57.inventory.read";
const BUY_MANAGE = "m58.procurement.manage";
const INVOICE_MATCH = "m58.invoice.match";
const DESK_MANAGE = "m63.ticket.manage";

export const OFFICE = {
  M47: {
    figures: [
      hr("staffActive", STAFF_READ, staffActive),
      hr("positionsOpen", STAFF_READ, positionsOpen),
      hr("joiningTasks", STAFF_READ, joiningTasks),
      hr("contractsEnding", STAFF_READ, contractsEnding),
    ],
    series: [],
  },
  M48: {
    figures: [
      payroll("payRunsOpen", PAYROLL_READ, payRuns("draft", "calculated")),
      payroll("payRunsToPay", PAYROLL_READ, payRuns("approved")),
    ],
    series: [],
  },
  M49: {
    figures: [
      time("leaveToDecide", LEAVE_APPROVE, leaveToDecide),
      time("staffOnLeave", LEAVE_APPROVE, staffOnLeave),
      time("staffAbsent", "m49.policy.manage", staffAbsent),
    ],
    series: [],
  },
  M57: {
    figures: [
      store("stockLow", STOCK_READ, stock(false)),
      store("stockOut", STOCK_READ, stock(true)),
      store("assetsRepair", STOCK_READ, assetsRepair),
    ],
    series: [],
  },
  M58: {
    figures: [
      buying("requestsToDecide", BUY_MANAGE, requestsToDecide),
      buying("ordersWaiting", BUY_MANAGE, ordersWaiting),
      buying("invoicesToCheck", INVOICE_MATCH, invoicesToCheck),
      buying("invoicesToPay", INVOICE_MATCH, invoicesToPay),
    ],
    series: [],
  },
  M63: {
    figures: [
      desk("ticketsOpen", DESK_MANAGE, (ctx, right) => count(tickets(ctx, right))),
      desk("ticketsLate", DESK_MANAGE, (ctx, right) =>
        count(tickets(ctx, right).filter((row) => Date.parse(row.dueBy) < Date.now())),
      ),
      desk("ticketsNoOwner", DESK_MANAGE, (ctx, right) =>
        count(tickets(ctx, right).filter((row) => row.assignedToStaffProfileId === null)),
      ),
    ],
    series: [],
  },
} as const satisfies Readonly<Record<string, Dashboard>>;
