import {
  AccessTapInputSchema,
  AccessTapSchema,
  CampusCardIssueInputSchema,
  CampusCardReplaceInputSchema,
  CampusCardSchema,
  type CampusCardIssueInput,
} from "@nexus/contracts";
import { ApiFailure } from "../context";
import { mockDb } from "../db";
import { heldInScope } from "./m56";
import { MANAGE, READ, invalidWalletInput, walletInput, writeM56 } from "./m56-writes";
import { found } from "./route";
import { json, newId } from "./write";

function issueCard(input: CampusCardIssueInput, tenantId: string, now: Date) {
  const issuedOn = now.toISOString().slice(0, 10);
  const holder = mockDb.roleProfiles.find(
    (row) =>
      row.tenantId === tenantId &&
      row.id === input.holderRefId &&
      row.kind === input.holderKind &&
      row.status === "active",
  );
  if (!holder) throw invalidWalletInput("holderRefId");
  if (input.expiresOn !== null && input.expiresOn <= issuedOn)
    throw invalidWalletInput("expiresOn");
  if (
    mockDb.campusCards.some(
      (row) =>
        row.tenantId === tenantId && row.holderRefId === holder.id && row.status === "active",
    )
  )
    throw new ApiFailure("conflict");
  const row = walletInput(CampusCardSchema, {
    ...input,
    id: newId("campus-card"),
    tenantId,
    status: "active",
    issuedOn,
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
  });
  return {
    status: 201 as const,
    row,
    targetType: "campusCard",
    fields: [
      "id",
      "holderKind",
      "holderRefId",
      "cardNumberLast4",
      "form",
      "status",
      "issuedOn",
      "expiresOn",
    ],
    apply: () => {
      mockDb.campusCards.push(row);
    },
  };
}

export const m56CardWriteHandlers = [
  writeM56("post", "/campus-cards", [MANAGE], "create", ({ viewer, raw, now }) =>
    issueCard(walletInput(CampusCardIssueInputSchema, raw), viewer.tenantId, now),
  ),
  writeM56("post", "/campus-cards/:id/replace", [MANAGE], "create", ({ viewer, id, raw, now }) => {
    const card = found(heldInScope(mockDb.campusCards, viewer).find((row) => row.id === id));
    const input = walletInput(CampusCardReplaceInputSchema, raw);
    if (card.status !== "lost" && card.status !== "blocked") throw new ApiFailure("conflict");
    return issueCard(
      { ...input, holderKind: card.holderKind, holderRefId: card.holderRefId },
      viewer.tenantId,
      now,
    );
  }),
  writeM56(
    "post",
    "/campus-cards/:id/report-lost",
    [MANAGE, READ],
    "card",
    ({ viewer, id, now }) => {
      const card = found(heldInScope(mockDb.campusCards, viewer).find((row) => row.id === id));
      if (card.status !== "active") throw new ApiFailure("conflict");
      const row = walletInput(CampusCardSchema, {
        ...card,
        status: "lost",
        updatedAt: now.toISOString(),
      });
      return {
        status: 200,
        row,
        targetType: "campusCard",
        fields: ["status", "updatedAt"],
        apply: () => {
          mockDb.campusCards[mockDb.campusCards.indexOf(card)] = row;
        },
      };
    },
  ),
  writeM56("post", "/campus-cards/:id/block", [MANAGE], "card", ({ viewer, id, now }) => {
    const card = found(heldInScope(mockDb.campusCards, viewer).find((row) => row.id === id));
    if (card.status !== "active" && card.status !== "lost") throw new ApiFailure("conflict");
    const row = walletInput(CampusCardSchema, {
      ...card,
      status: "blocked",
      updatedAt: now.toISOString(),
    });
    return {
      status: 200,
      row,
      targetType: "campusCard",
      fields: ["status", "updatedAt"],
      apply: () => {
        mockDb.campusCards[mockDb.campusCards.indexOf(card)] = row;
      },
    };
  }),
  writeM56("post", "/access-taps", [MANAGE], "tap", ({ viewer, raw, now }) => {
    const input = walletInput(AccessTapInputSchema, raw);
    const tenantId = viewer.tenantId;
    const replay = mockDb.accessTaps.find(
      (row) => row.tenantId === tenantId && row.clientId === input.clientId,
    );
    if (replay) {
      if (replay.deviceId !== input.deviceId) throw new ApiFailure("conflict");
      return json(replay);
    }
    found(mockDb.campusCards.find((row) => row.tenantId === tenantId && row.id === input.cardId));
    if (Date.parse(input.at) > now.getTime() + 5 * 60_000) throw invalidWalletInput("at");
    const row = walletInput(AccessTapSchema, { ...input, id: newId("access-tap"), tenantId });
    return {
      status: 201,
      row,
      targetType: "accessTap",
      fields: Object.keys(row),
      apply: () => {
        mockDb.accessTaps.push(row);
      },
    };
  }),
];
