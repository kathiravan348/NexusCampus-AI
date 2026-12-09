import { z } from "zod";
import {
  CurrencyCodeSchema,
  IdSchema,
  IsoDateSchema,
  MinorUnitsSchema,
  NameSchema,
  UtcDateTimeSchema,
} from "./common";

const timestamps = {
  createdAt: UtcDateTimeSchema,
  updatedAt: UtcDateTimeSchema,
};

function sortableInstant(value: string) {
  // UTC timestamps can omit seconds or include fractions finer than milliseconds.
  const [time = "", fraction = ""] = value.slice(0, -1).split(".");
  return `${time.padEnd(19, ":00")}.${fraction.replace(/0+$/, "")}`;
}

function timestampsInOrder({ createdAt, updatedAt }: { createdAt: string; updatedAt: string }) {
  return sortableInstant(updatedAt) >= sortableInstant(createdAt);
}

const timestampIssue = {
  message: "updatedAt is before createdAt",
  path: ["updatedAt"],
};

export const InventoryStoreSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    institutionId: IdSchema,
    name: NameSchema,
    code: z.string().regex(/^[A-Z0-9-]{2,20}$/),
    custodianStaffProfileId: IdSchema.nullable(),
    active: z.boolean(),
    ...timestamps,
  })
  .refine(timestampsInOrder, timestampIssue);
export type InventoryStore = z.infer<typeof InventoryStoreSchema>;

export const StockUnitSchema = z.enum(["each", "box", "pack", "kg", "litre", "metre", "ream"]);
export type StockUnit = z.infer<typeof StockUnitSchema>;

export const StockItemSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    sku: z.string().regex(/^[A-Z0-9-]{2,40}$/),
    name: NameSchema,
    unit: StockUnitSchema,
    reorderLevel: z.int().min(0),
    reorderQuantity: z.int().min(0),
    unitCost: MinorUnitsSchema.min(0),
    currency: CurrencyCodeSchema,
    active: z.boolean(),
    ...timestamps,
  })
  .refine(timestampsInOrder, timestampIssue);
export type StockItem = z.infer<typeof StockItemSchema>;

export const StockMovementKindSchema = z.enum([
  "receipt",
  "issue",
  "transfer_out",
  "transfer_in",
  "adjustment",
  "count_correction",
]);
export type StockMovementKind = z.infer<typeof StockMovementKindSchema>;

function isTransferKind(kind: StockMovementKind) {
  return kind === "transfer_out" || kind === "transfer_in";
}

function isSignedAdjustmentKind(kind: StockMovementKind) {
  return kind === "adjustment" || kind === "count_correction";
}

/** L2 outbox record keyed by `clientId` for offline replay. */
export const StockMovementSchema = z
  .strictObject({
    id: IdSchema,
    clientId: z.uuid(),
    tenantId: IdSchema,
    storeId: IdSchema,
    stockItemId: IdSchema,
    kind: StockMovementKindSchema,
    quantity: z.int(),
    counterpartStoreId: IdSchema.nullable(),
    issuedToStaffProfileId: IdSchema.nullable(),
    reason: z.string().trim().min(1).max(300).nullable(),
    recordedByStaffProfileId: IdSchema,
    occurredAt: UtcDateTimeSchema,
    createdAt: UtcDateTimeSchema,
  })
  .refine((movement) => movement.quantity !== 0, {
    message: "quantity must not be zero",
    path: ["quantity"],
  })
  .refine((movement) => isSignedAdjustmentKind(movement.kind) || movement.quantity > 0, {
    message: "quantity must be positive unless kind is adjustment or count_correction",
    path: ["quantity"],
  })
  .refine((movement) => (movement.counterpartStoreId !== null) === isTransferKind(movement.kind), {
    message: "counterpartStoreId is set iff kind is transfer_out or transfer_in",
    path: ["counterpartStoreId"],
  })
  .refine(
    (movement) =>
      movement.counterpartStoreId === null || movement.counterpartStoreId !== movement.storeId,
    {
      message: "counterpartStoreId must differ from storeId",
      path: ["counterpartStoreId"],
    },
  )
  .refine((movement) => movement.issuedToStaffProfileId === null || movement.kind === "issue", {
    message: "issuedToStaffProfileId is allowed only when kind is issue",
    path: ["issuedToStaffProfileId"],
  })
  .refine((movement) => !isSignedAdjustmentKind(movement.kind) || movement.reason !== null, {
    message: "reason is required when kind is adjustment or count_correction",
    path: ["reason"],
  })
  .refine(
    (movement) => sortableInstant(movement.createdAt) >= sortableInstant(movement.occurredAt),
    {
      message: "createdAt is before occurredAt",
      path: ["createdAt"],
    },
  );
export type StockMovement = z.infer<typeof StockMovementSchema>;

export const StockMovementInputSchema = z
  .strictObject({
    clientId: z.uuid(),
    storeId: IdSchema,
    stockItemId: IdSchema,
    kind: StockMovementKindSchema.extract(["receipt", "issue", "transfer_out", "adjustment"]),
    quantity: z.int().min(-1_000_000).max(1_000_000),
    counterpartStoreId: IdSchema.nullable(),
    issuedToStaffProfileId: IdSchema.nullable(),
    reason: z.string().trim().min(1).max(300).nullable(),
    occurredAt: UtcDateTimeSchema,
  })
  .refine((m) => (m.kind === "adjustment" ? m.quantity !== 0 : m.quantity > 0), {
    message: "Invalid quantity for movement kind",
    path: ["quantity"],
  })
  .refine(
    (m) =>
      (m.counterpartStoreId !== null) === (m.kind === "transfer_out") &&
      m.counterpartStoreId !== m.storeId,
    { message: "Invalid counterpart store for movement kind", path: ["counterpartStoreId"] },
  )
  .refine((m) => m.issuedToStaffProfileId === null || m.kind === "issue", {
    message: "A staff recipient is allowed only for an issue",
    path: ["issuedToStaffProfileId"],
  })
  .refine((m) => m.kind !== "adjustment" || m.reason !== null, {
    message: "An adjustment requires a reason",
    path: ["reason"],
  });
export type StockMovementInput = z.infer<typeof StockMovementInputSchema>;

/** Computed stock balance per store and item, read only. */
export const StockLevelSchema = z.strictObject({
  tenantId: IdSchema,
  storeId: IdSchema,
  stockItemId: IdSchema,
  onHand: z.int(),
  belowReorder: z.boolean(),
});
export type StockLevel = z.infer<typeof StockLevelSchema>;

export const AssetCategorySchema = z.enum([
  "furniture",
  "it",
  "lab",
  "vehicle",
  "sports",
  "building",
  "other",
]);
export type AssetCategory = z.infer<typeof AssetCategorySchema>;

export const AssetDepreciationMethodSchema = z.enum(["straight_line", "none"]);
export type AssetDepreciationMethod = z.infer<typeof AssetDepreciationMethodSchema>;

export const AssetStatusSchema = z.enum(["in_use", "in_store", "under_repair", "disposed", "lost"]);
export type AssetStatus = z.infer<typeof AssetStatusSchema>;

export const AssetStatusInputSchema = z
  .strictObject({ status: AssetStatusSchema, disposedOn: IsoDateSchema.nullable() })
  .refine((a) => (a.disposedOn !== null) === (a.status === "disposed"), {
    message: "A disposal date is required only for a disposed asset",
    path: ["disposedOn"],
  });
export type AssetStatusInput = z.infer<typeof AssetStatusInputSchema>;

export const AssetSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    institutionId: IdSchema,
    tag: z.string().regex(/^[A-Z0-9-]{3,30}$/),
    name: NameSchema,
    category: AssetCategorySchema,
    locationText: z.string().trim().min(1).max(200).nullable(),
    custodianStaffProfileId: IdSchema.nullable(),
    purchasedOn: IsoDateSchema,
    purchaseCost: MinorUnitsSchema.min(1),
    currency: CurrencyCodeSchema,
    depreciationMethod: AssetDepreciationMethodSchema,
    usefulLifeMonths: z.int().min(1).max(600).nullable(),
    residualValue: MinorUnitsSchema.min(0),
    status: AssetStatusSchema,
    disposedOn: IsoDateSchema.nullable(),
    /** Opaque D126 file id only — no storage key or URL. */
    photoFileId: IdSchema.nullable(),
    ...timestamps,
  })
  .refine(
    (asset) => (asset.usefulLifeMonths !== null) === (asset.depreciationMethod === "straight_line"),
    {
      message: "usefulLifeMonths is set iff depreciationMethod is straight_line",
      path: ["usefulLifeMonths"],
    },
  )
  .refine((asset) => asset.residualValue <= asset.purchaseCost, {
    message: "residualValue cannot exceed purchaseCost",
    path: ["residualValue"],
  })
  .refine((asset) => (asset.disposedOn !== null) === (asset.status === "disposed"), {
    message: "disposedOn is set iff status is disposed",
    path: ["disposedOn"],
  })
  .refine((asset) => asset.disposedOn === null || asset.disposedOn >= asset.purchasedOn, {
    message: "disposedOn is before purchasedOn",
    path: ["disposedOn"],
  })
  .refine(timestampsInOrder, timestampIssue);
export type Asset = z.infer<typeof AssetSchema>;

/** Computed asset depreciation snapshot as of a calendar date. */
export const AssetDepreciationSchema = z
  .strictObject({
    tenantId: IdSchema,
    assetId: IdSchema,
    asOf: IsoDateSchema,
    purchaseCost: MinorUnitsSchema.min(1),
    residualValue: MinorUnitsSchema.min(0),
    accumulated: MinorUnitsSchema.min(0),
    bookValue: MinorUnitsSchema.min(0),
    currency: CurrencyCodeSchema,
  })
  .refine((dep) => dep.residualValue <= dep.purchaseCost, {
    message: "residualValue cannot exceed purchaseCost",
    path: ["residualValue"],
  })
  .refine((dep) => dep.bookValue === dep.purchaseCost - dep.accumulated, {
    message: "bookValue must equal purchaseCost minus accumulated",
    path: ["bookValue"],
  })
  .refine((dep) => dep.bookValue >= dep.residualValue, {
    message: "bookValue cannot be below residualValue",
    path: ["bookValue"],
  });
export type AssetDepreciation = z.infer<typeof AssetDepreciationSchema>;
