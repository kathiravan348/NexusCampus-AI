import {
  ReportCardRemarksInputSchema,
  ReportCardSchema,
  ReportCardStatusInputSchema,
  ReportCardsMadeSchema,
  ReportCardsStatusInputSchema,
  type ReportCard,
  type ReportCardStatusInput,
} from "@nexus/contracts";
import { ApiFailure, ofTenant, type Viewer } from "../context";
import { mockDb } from "../db";
import { allowedAt } from "./m02Granting";
import { invalid } from "./m15Writes";
import { activeStaffId, clash } from "./m18Setup";
import { found } from "./route";
import { appendAudit, json, readBody, writeRoute } from "./write";

/* Steps and remarks of report cards (NEX-813, D322), as `m22/cards.py`. */

export const PUBLISH = "m22.reports.publish";
export const MAKER = { module: "M22", permission: PUBLISH } as const;
const PREVIOUS = {
  draft: "approved",
  approved: "draft",
  published: "approved",
  withdrawn: "published",
} as const;

/** These cards in the given order; not found when one is missing or at a place without the rights. */
export function cardsAt(viewer: Viewer, ids: readonly string[], ...rights: string[]) {
  const rows = ofTenant(mockDb.reportCards, viewer.tenantId);
  return [...new Set(ids)].map((id) => {
    const card = found(rows.find((row) => row.id === id));
    const place = found(
      card.classGroupId === null
        ? mockDb.learners.find((row) => row.id === card.learnerId)
        : mockDb.classGroups.find((row) => row.id === card.classGroupId),
    );
    if (!rights.every((right) => allowedAt(viewer, right, place.institutionId, place.campusId))) {
      throw new ApiFailure("not_found");
    }
    return card;
  });
}

export const sameTerm = (a: ReportCard, b: ReportCard) =>
  a.learnerId === b.learnerId && a.academicYearId === b.academicYearId && a.periodId === b.periodId;

async function audited(viewer: Viewer, action: string, id: string, fields: string[]) {
  await appendAudit(viewer, {
    module: "M22",
    action: `m22.reportCard.${action}`,
    targetType: "reportCard",
    targetId: id,
    fields,
  });
}

/** Moves all of them or none. Publishing a card supersedes the published card of the same term. */
async function move(
  viewer: Viewer,
  ids: readonly string[],
  status: ReportCardStatusInput["status"],
) {
  activeStaffId(viewer);
  const cards = cardsAt(viewer, ids, PUBLISH);
  if (cards.some((card) => card.status !== PREVIOUS[status])) {
    clash("status", "Invalid transition");
  }
  const now = new Date().toISOString();
  for (const card of cards) {
    const old =
      status === "published" &&
      mockDb.reportCards.find((row) => row.status === "published" && sameTerm(row, card));
    if (old) {
      Object.assign(old, { status: "superseded", publishedAt: null, updatedAt: now });
      await audited(viewer, "superseded", old.id, ["status"]);
    }
    const publishedAt = status === "published" ? now : null;
    Object.assign(card, ReportCardSchema.parse({ ...card, status, publishedAt, updatedAt: now }));
    await audited(viewer, "statusChanged", card.id, ["status"]);
  }
  return cards;
}

export const m22CardHandlers = [
  writeRoute("post", "/report-cards/status", MAKER, async ({ viewer, request }) => {
    const { cardIds, status } = await readBody(request, ReportCardsStatusInputSchema);
    const cards = await move(viewer, cardIds, status);
    return json(ReportCardsMadeSchema.parse({ made: cards.length }));
  }),
  writeRoute("post", "/report-cards/:id/status", MAKER, async ({ viewer, request, params }) => {
    const { status } = await readBody(request, ReportCardStatusInputSchema);
    const [card] = await move(viewer, [params["id"] ?? ""], status);
    return json(card);
  }),
  writeRoute("put", "/report-cards/:id/remarks", MAKER, async ({ viewer, request, params }) => {
    const input = await readBody(request, ReportCardRemarksInputSchema);
    activeStaffId(viewer);
    const card = cardsAt(viewer, [params["id"] ?? ""], PUBLISH)[0]!;
    if (card.status !== "draft") clash("status", "Only a draft can change");
    const given = new Map(input.lines.map((row) => [row.subjectId, row.remark || null]));
    const known = new Set(card.lines.map((line) => line.subjectId));
    if (given.size !== input.lines.length || [...given.keys()].some((id) => !known.has(id))) {
      invalid("lines", "Each subject of the card once");
    }
    const lines = card.lines.map((line) => ({
      ...line,
      remark: given.get(line.subjectId) ?? null,
    }));
    const overallRemark = input.overallRemark || null;
    Object.assign(card, { lines, overallRemark, updatedAt: new Date().toISOString() });
    await audited(viewer, "remarksChanged", card.id, ["remark", "overallRemark"]);
    return json(card);
  }),
];
