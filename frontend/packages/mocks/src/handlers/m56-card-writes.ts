import { AccessTapInputSchema, AccessTapSchema, CampusCardSchema } from "@nexus/contracts";
import { ApiFailure } from "../context";
import { mockDb } from "../db";
import { heldInScope } from "./m56";
import { MANAGE, READ, invalidWalletInput, walletInput, writeM56 } from "./m56-writes";
import { found } from "./route";
import { json, newId } from "./write";

export const m56CardWriteHandlers = [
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
