import {
  CatalogueAdoptionInputSchema,
  CatalogueAdoptionSchema,
  CatalogueStatusInputSchema,
  ComparisonDecisionInputSchema,
  ComparisonSuggestionSchema,
  InheritedSettingSchema,
  RoyaltyCorrectionInputSchema,
  RoyaltyStatementSchema,
  SettingOverrideSchema,
  SharedCatalogueItemSchema,
  canCorrectStatement,
  groupSettingInputFor,
  royaltyOf,
  settingOverrideInputFor,
} from "@nexus/contracts";
import { ApiFailure } from "../context";
import { mockDb } from "../db";
import { onlineWrite, ownRow, replaceRow } from "./online-write";
import { newId } from "./write";

/** M73 write handlers (NEX-763, NEX-773, NEX-774; D259–D261): AI comparisons, catalogue, settings, royalties. Every change is audited. */
const COMPARE = { module: "M73", permission: "m73.comparison.decide" } as const;
const CATALOGUE = { module: "M73", permission: "m73.catalogue.manage" } as const;
const SETTINGS = { module: "M73", permission: "m73.settings.manage" } as const;
const FRANCHISE = { module: "M73", permission: "m73.franchise.manage" } as const;

export const m73WriteHandlers = [
  onlineWrite("post", "/comparison-suggestions/:id/decision", COMPARE, (ctx) => {
    const old = ownRow(mockDb.comparisonSuggestions, ctx.viewer, ctx.id);
    const { decision } = ctx.input(ComparisonDecisionInputSchema);
    if (old.decision !== "pending") throw new ApiFailure("conflict");
    const row = ComparisonSuggestionSchema.parse({
      ...old,
      decision,
      decidedByStaffProfileId: ctx.staffId,
      decidedAt: ctx.now,
    });
    return {
      row,
      targetType: "comparisonSuggestion",
      fields: ["decision", "decidedByStaffProfileId", "decidedAt"],
      apply: () => {
        mockDb.comparisonSuggestions = replaceRow(mockDb.comparisonSuggestions, row);
      },
    };
  }),
  onlineWrite("post", "/group-catalogue-items/:id/status", CATALOGUE, (ctx) => {
    const old = ownRow(mockDb.groupCatalogueItems, ctx.viewer, ctx.id);
    const { status } = ctx.input(CatalogueStatusInputSchema);
    const needed = status === "published" ? "draft" : "published";
    if (old.status !== needed) throw new ApiFailure("conflict");
    const row = SharedCatalogueItemSchema.parse({
      ...old,
      status,
      publishedAt: old.publishedAt ?? ctx.now,
      updatedAt: ctx.now,
    });
    return {
      row,
      targetType: "sharedCatalogueItem",
      fields: ["status", "publishedAt", "updatedAt"],
      apply: () => {
        mockDb.groupCatalogueItems = replaceRow(mockDb.groupCatalogueItems, row);
      },
    };
  }),
  onlineWrite("post", "/catalogue-adoptions", CATALOGUE, (ctx) => {
    const input = ctx.input(CatalogueAdoptionInputSchema);
    const item = ownRow(mockDb.groupCatalogueItems, ctx.viewer, input.itemId);
    ownRow(mockDb.institutions, ctx.viewer, input.institutionId);
    const used = mockDb.catalogueAdoptions.some(
      (row) => row.itemId === item.id && row.institutionId === input.institutionId,
    );
    if (item.status !== "published" || used) throw new ApiFailure("conflict");
    const row = CatalogueAdoptionSchema.parse({
      ...input,
      id: newId("catalogue-adoption"),
      tenantId: ctx.viewer.tenantId,
      adoptedVersion: item.version,
      adoptedAt: ctx.now,
    });
    return {
      row,
      targetType: "catalogueAdoption",
      fields: Object.keys(row),
      status: 201,
      apply: () => {
        mockDb.catalogueAdoptions = [...mockDb.catalogueAdoptions, row];
      },
    };
  }),
  onlineWrite("patch", "/group-settings/:id", SETTINGS, (ctx) => {
    const old = ownRow(mockDb.groupSettings, ctx.viewer, ctx.id);
    const input = ctx.input(groupSettingInputFor(old.key));
    const hasOwn = mockDb.settingOverrides.some(
      (row) => row.tenantId === old.tenantId && row.key === old.key,
    );
    // A locked value beside an institution's own one would leave it open which counts.
    if (input.lock === "locked" && hasOwn) throw new ApiFailure("conflict");
    const row = InheritedSettingSchema.parse({
      ...old,
      ...input,
      updatedByStaffProfileId: ctx.staffId,
      updatedAt: ctx.now,
    });
    return {
      row,
      targetType: "groupSetting",
      fields: ["value", "lock", "updatedByStaffProfileId", "updatedAt"],
      apply: () => {
        mockDb.groupSettings = replaceRow(mockDb.groupSettings, row);
      },
    };
  }),
  onlineWrite("post", "/group-settings/:id/overrides", SETTINGS, (ctx) => {
    const setting = ownRow(mockDb.groupSettings, ctx.viewer, ctx.id);
    const input = ctx.input(settingOverrideInputFor(setting.key));
    ownRow(mockDb.institutions, ctx.viewer, input.institutionId);
    if (setting.lock === "locked") throw new ApiFailure("conflict");
    const old = mockDb.settingOverrides.find(
      (row) => row.key === setting.key && row.institutionId === input.institutionId,
    );
    const row = SettingOverrideSchema.parse({
      ...input,
      id: old?.id ?? newId("setting-override"),
      tenantId: ctx.viewer.tenantId,
      key: setting.key,
      setByStaffProfileId: ctx.staffId,
      setAt: ctx.now,
    });
    return {
      row,
      targetType: "settingOverride",
      fields: old ? ["value", "setByStaffProfileId", "setAt"] : Object.keys(row),
      status: old ? 200 : 201,
      apply: () => {
        mockDb.settingOverrides = old
          ? replaceRow(mockDb.settingOverrides, row)
          : [...mockDb.settingOverrides, row];
      },
    };
  }),
  onlineWrite("delete", "/setting-overrides/:id", SETTINGS, (ctx) => {
    const row = ownRow(mockDb.settingOverrides, ctx.viewer, ctx.id);
    return {
      row,
      targetType: "settingOverride",
      fields: ["removed"],
      apply: () => {
        mockDb.settingOverrides = mockDb.settingOverrides.filter((old) => old.id !== row.id);
      },
    };
  }),
  onlineWrite("post", "/royalty-statements/:id/issue", FRANCHISE, (ctx) => {
    const old = ownRow(mockDb.royaltyStatements, ctx.viewer, ctx.id);
    if (old.status !== "draft") throw new ApiFailure("conflict");
    const row = RoyaltyStatementSchema.parse({ ...old, status: "issued", issuedAt: ctx.now });
    return {
      row,
      targetType: "royaltyStatement",
      fields: ["status", "issuedAt"],
      apply: () => {
        mockDb.royaltyStatements = replaceRow(mockDb.royaltyStatements, row);
      },
    };
  }),
  onlineWrite("post", "/royalty-statements/:id/corrections", FRANCHISE, (ctx) => {
    const old = ownRow(mockDb.royaltyStatements, ctx.viewer, ctx.id);
    const agreement = ownRow(mockDb.franchiseAgreements, ctx.viewer, old.agreementId);
    const { baseMinor } = ctx.input(RoyaltyCorrectionInputSchema);
    if (
      agreement.rateBps === null ||
      baseMinor === old.baseMinor ||
      !canCorrectStatement(old, agreement, mockDb.royaltyStatements)
    ) {
      throw new ApiFailure("conflict");
    }
    // Append-only: the old statement stays as it was sent.
    const row = RoyaltyStatementSchema.parse({
      ...old,
      id: newId("royalty-statement"),
      baseMinor,
      royaltyMinor: royaltyOf(baseMinor, agreement.rateBps),
      status: "issued",
      issuedAt: ctx.now,
      createdAt: ctx.now,
      providerReference: null,
      correctsStatementId: old.id,
    });
    return {
      row,
      targetType: "royaltyStatement",
      fields: Object.keys(row),
      status: 201,
      apply: () => {
        mockDb.royaltyStatements = [...mockDb.royaltyStatements, row];
      },
    };
  }),
];
