import type { CampusEvent, HomeFigure, ShopOrder } from "@nexus/contracts";
import { tenantDate } from "../context";
import { mockDb } from "../db";
import { TRANSPORT } from "./figures-movement";
import { figure, rows, type Ctx, type Dashboard, type FigureSource } from "./figures-parts";
import { campusesWithin } from "./m61Places";
import { count } from "./module-figures-core";
import { learnersAt } from "./places";

/** The backend's `m28/module_campus.py`: nothing about health, a refused meal or a missing person (D343). */
const DAY_MS = 86_400_000;
type Find = FigureSource["find"];

const isToday = (ctx: Ctx, moment: string) => tenantDate(ctx.viewer.tenantId, moment) === ctx.today;
const within = (moment: string, days: number) => {
  const wait = Date.parse(moment) - Date.now();
  return wait > 0 && wait <= days * DAY_MS;
};
/** Rows of the campuses at a place of the right. */
function here<T extends { tenantId: string; campusId: string }>(
  ctx: Ctx,
  right: string,
  items: readonly T[],
): T[] {
  const campuses = campusesWithin(ctx.viewer, right);
  return rows(ctx, items).filter((row) => campuses.has(row.campusId));
}

const blocks = (ctx: Ctx, right: string) => here(ctx, right, mockDb.hostelBlocks);
function beds(ctx: Ctx, right: string) {
  const ids = new Set(blocks(ctx, right).map((row) => row.id));
  const rooms = new Set(
    rows(ctx, mockDb.hostelRooms)
      .filter((row) => ids.has(row.blockId))
      .map((row) => row.id),
  );
  return rows(ctx, mockDb.bedAllocations).filter(
    (row) => row.status === "active" && rooms.has(row.roomId),
  );
}

const bedsFree: Find = (ctx, right) => {
  const active = new Set(
    blocks(ctx, right)
      .filter((row) => row.active)
      .map((row) => row.id),
  );
  const usable = rows(ctx, mockDb.hostelRooms).filter(
    (row) => row.active && active.has(row.blockId),
  );
  const ids = new Set(usable.map((row) => row.id));
  const taken = beds(ctx, right).filter((row) => ids.has(row.roomId)).length;
  return { value: Math.max(0, usable.reduce((sum, row) => sum + row.beds, 0) - taken) };
};

function passes(ctx: Ctx, right: string) {
  const boarders = new Set(beds(ctx, right).map((row) => row.learnerId));
  return rows(ctx, mockDb.outPasses).filter((row) => boarders.has(row.learnerId));
}

const mealsOrdered: Find = (ctx, right) => {
  const menus = new Set(
    here(ctx, right, mockDb.dailyMenus)
      .filter((row) => row.date === ctx.today)
      .map((row) => row.id),
  );
  return count(
    rows(ctx, mockDb.preOrders).filter(
      (row) => row.status === "placed" && menus.has(row.dailyMenuId),
    ),
  );
};

const canteenSales: Find = (ctx, right) => {
  const voided = new Set(
    rows(ctx, mockDb.posSaleRefunds)
      .filter((row) => row.kind === "void")
      .map((row) => row.saleId),
  );
  return count(
    here(ctx, right, mockDb.posSales).filter((row) => isToday(ctx, row.at) && !voided.has(row.id)),
  );
};

const mealPlansActive: Find = (ctx, right) => {
  const learners = learnersAt(ctx.viewer, right);
  return count(
    rows(ctx, mockDb.mealPlans).filter(
      (row) =>
        row.status === "active" &&
        row.startsOn <= ctx.today &&
        row.endsOn >= ctx.today &&
        learners.has(row.learnerId),
    ),
  );
};

const shop =
  (status: ShopOrder["status"]): Find =>
  (ctx, right) =>
    count(here(ctx, right, mockDb.shopOrders).filter((row) => row.status === status));

/** Events of the campuses, and those of the whole organisation. */
function events(ctx: Ctx, right: string, status: CampusEvent["status"]) {
  const campuses = campusesWithin(ctx.viewer, right);
  return rows(ctx, mockDb.campusEvents).filter(
    (row) => row.status === status && (row.campusId === null || campuses.has(row.campusId)),
  );
}

const eventRegistrations: Find = (ctx, right) => {
  const coming = new Set(
    events(ctx, right, "published")
      .filter((row) => Date.parse(row.startsAt) > Date.now())
      .map((row) => row.id),
  );
  return count(
    rows(ctx, mockDb.eventRegistrations).filter(
      (row) => row.status === "registered" && coming.has(row.eventId),
    ),
  );
};

const outingsSoon: Find = (ctx, right) => {
  const versions = rows(ctx, mockDb.tripVersions);
  return count(
    here(ctx, right, mockDb.trips)
      .filter((row) => row.status === "open_for_consent" || row.status === "confirmed")
      .filter((trip) =>
        versions.some(
          (row) =>
            row.tripId === trip.id &&
            row.version === trip.currentVersion &&
            within(row.departsAt, 14),
        ),
      ),
  );
};

const consentsOpen: Find = (ctx, right) => {
  const answers = rows(ctx, mockDb.tripConsents);
  const waiting = here(ctx, right, mockDb.trips)
    .filter((row) => row.status === "open_for_consent")
    .flatMap((trip) => {
      const answered = new Set(
        answers
          .filter((row) => row.tripId === trip.id && row.tripVersion === trip.currentVersion)
          .map((row) => row.learnerId),
      );
      return trip.learnerIds.filter((id) => !answered.has(id));
    });
  return count(waiting);
};

const from =
  (moduleId: HomeFigure["moduleId"], href: string) =>
  (code: HomeFigure["code"], right: string, find: Find): FigureSource =>
    figure(code, moduleId, right, "count", href, find);

const hostel = from("M53", "/campus/hostel");
const canteen = from("M54", "/campus/canteen");
const store = from("M55", "/campus/store");
const event = from("M64", "/campus/events");
const outing = from("M66", "/campus/trips");
const HOSTEL_MANAGE = "m53.hostel.manage";
const PASS_APPROVE = "m53.outpass.approve";
const MENU_MANAGE = "m54.menu.manage";
const STORE_MANAGE = "m55.store.manage";
const EVENTS_MANAGE = "m64.events.manage";
const TRIPS_MANAGE = "m66.trips.manage";

export const CAMPUS = {
  M52: { figures: TRANSPORT.figures, series: [] },
  M53: {
    figures: [
      hostel("bedsInUse", HOSTEL_MANAGE, (ctx, right) => count(beds(ctx, right))),
      hostel("bedsFree", HOSTEL_MANAGE, bedsFree),
      hostel("outPassesToDecide", PASS_APPROVE, (ctx, right) =>
        count(passes(ctx, right).filter((row) => row.status === "requested")),
      ),
      hostel("boardersLate", PASS_APPROVE, (ctx, right) =>
        count(
          passes(ctx, right).filter(
            (row) =>
              row.status === "overdue" ||
              (row.status === "out" && Date.parse(row.returnBy) < Date.now()),
          ),
        ),
      ),
    ],
    series: [],
  },
  M54: {
    figures: [
      canteen("mealsOrdered", MENU_MANAGE, mealsOrdered),
      canteen("canteenSales", MENU_MANAGE, canteenSales),
      canteen("mealPlansActive", MENU_MANAGE, mealPlansActive),
    ],
    series: [],
  },
  M55: {
    figures: [
      store("shopToPrepare", STORE_MANAGE, shop("paid")),
      store("shopToCollect", STORE_MANAGE, shop("ready")),
      store("shopSales", STORE_MANAGE, (ctx, right) =>
        count(
          here(ctx, right, mockDb.shopSales).filter(
            (row) => row.kind === "sale" && isToday(ctx, row.at),
          ),
        ),
      ),
    ],
    series: [],
  },
  M64: {
    figures: [
      event("eventsSoon", EVENTS_MANAGE, (ctx, right) =>
        count(events(ctx, right, "published").filter((row) => within(row.startsAt, 7))),
      ),
      event("eventRegistrations", EVENTS_MANAGE, eventRegistrations),
      event("eventsDraft", EVENTS_MANAGE, (ctx, right) => count(events(ctx, right, "draft"))),
    ],
    series: [],
  },
  M66: {
    figures: [
      outing("outingsNow", TRIPS_MANAGE, (ctx, right) =>
        count(here(ctx, right, mockDb.trips).filter((row) => row.status === "running")),
      ),
      outing("outingsSoon", TRIPS_MANAGE, outingsSoon),
      outing("consentsOpen", TRIPS_MANAGE, consentsOpen),
    ],
    series: [],
  },
} as const satisfies Readonly<Record<string, Dashboard>>;
