import type { ShopProduct, ShopVariant } from "@nexus/contracts";
import { CAMPUS, TENANT } from "./ids";
import { SHOP_PRODUCT as P, SHOP_VARIANT as V } from "./ids-stage6-shop";
import { STOCK_ITEMS } from "./inventory";
import { INSTITUTIONS } from "./tenants";

const { littleSteps: LS, riverside: RV, northbridge: NB, apex: AX, harmony: HM } = TENANT;
const catalogAt = "2026-09-01T08:00:00Z";

type VariantSpec = readonly [
  id: string,
  label: string,
  sku: string,
  price: number,
  stockSku?: string,
];

type ProductSpec = {
  id: string;
  name: string;
  category: ShopProduct["category"];
  variants: readonly VariantSpec[];
  allCampuses?: boolean;
  gradeLevels?: string[];
  active?: boolean;
};

function stockItemId(tenantId: string, sku: string): string {
  const item = STOCK_ITEMS.find((row) => row.tenantId === tenantId && row.sku === sku);
  if (!item) throw new Error(`Missing shop stock item ${sku} in ${tenantId}`);
  return item.id;
}

function catalog(tenantId: string, campusId: string, specs: readonly ProductSpec[]) {
  const currency = INSTITUTIONS.find((row) => row.tenantId === tenantId)?.locale.currency;
  if (!currency) throw new Error(`Missing institution currency for ${tenantId}`);
  return specs.map(
    ({ id, name, category, variants, allCampuses, gradeLevels = [], active = true }) => ({
      product: {
        id,
        tenantId,
        campusId: allCampuses ? null : campusId,
        name,
        category,
        gradeLevels,
        active,
        createdAt: catalogAt,
        updatedAt: catalogAt,
      },
      variants: variants.map(([variantId, label, sku, price, stockSku]) => ({
        id: variantId,
        tenantId,
        productId: id,
        label,
        sku,
        price,
        currency,
        stockItemId: stockSku ? stockItemId(tenantId, stockSku) : null,
        stockStoreId: null,
        active,
      })),
    }),
  );
}

const rows = [
  ...catalog(LS, CAMPUS.littleSteps, [
    {
      id: P.lsPolo,
      name: "School polo",
      category: "uniform",
      gradeLevels: ["Seedlings", "Explorer"],
      variants: [
        [V.lsPoloSmall, "Small", "POLO-S", 12_500],
        [V.lsPoloMedium, "Medium", "POLO-M", 13_500],
      ],
    },
    {
      id: P.lsBrush,
      name: "Wide paint brush",
      category: "stationery",
      allCampuses: true,
      variants: [
        [V.lsBrushSingle, "Single", "BRUSH-ONE", 8_000, "BRUSH"],
        [V.lsBrushPair, "Pair", "BRUSH-TWO", 15_000],
      ],
    },
    {
      id: P.lsApron,
      name: "Art apron",
      category: "other",
      active: false,
      variants: [[V.lsApronRed, "Red", "APRON-RED", 16_000]],
    },
  ]),
  ...catalog(RV, CAMPUS.riversideNorth, [
    {
      id: P.rvWorkbook,
      name: "Maths practice workbook",
      category: "books",
      allCampuses: true,
      variants: [
        [V.rvWorkbookBookOne, "Book 1", "MATHS-ONE", 1_100],
        [V.rvWorkbookBookTwo, "Book 2", "MATHS-TWO", 1_200],
      ],
    },
    {
      id: P.rvPaper,
      name: "A4 paper",
      category: "stationery",
      variants: [
        [V.rvPaperReam, "Ream", "A4-REAM", 550, "PAPER-A4"],
        [V.rvPaperCase, "Case", "A4-CASE", 2_600],
      ],
    },
    {
      id: P.rvCap,
      name: "Field sports cap",
      category: "sports",
      active: false,
      variants: [[V.rvCapNavy, "Navy", "CAP-NAVY", 850]],
    },
  ]),
  ...catalog(NB, CAMPUS.northbridge, [
    {
      id: P.nbStudioKit,
      name: "Studio tool kit",
      category: "kit",
      variants: [
        [V.nbKitStarter, "Starter", "STUDIO-START", 1_400],
        [V.nbKitExtended, "Extended", "STUDIO-EXT", 2_400],
      ],
    },
    {
      id: P.nbClay,
      name: "Pottery clay",
      category: "other",
      allCampuses: true,
      variants: [
        [V.nbClayOneKg, "1 kg", "CLAY-ONE", 400, "CLAY"],
        [V.nbClayTwoKg, "2 kg", "CLAY-TWO", 750],
      ],
    },
    {
      id: P.nbPortfolio,
      name: "Drawing portfolio",
      category: "stationery",
      active: false,
      variants: [[V.nbPortfolioA3, "A3", "PORTFOLIO-A3", 750]],
    },
  ]),
  ...catalog(AX, CAMPUS.apex, [
    {
      id: P.axExamGuide,
      name: "Exam practice guide",
      category: "books",
      allCampuses: true,
      variants: [
        [V.axGuideFoundation, "Foundation", "GUIDE-FDN", 18_000],
        [V.axGuideAdvanced, "Advanced", "GUIDE-ADV", 22_000],
      ],
    },
    {
      id: P.axPencils,
      name: "Exam pencils",
      category: "stationery",
      variants: [
        [V.axPencilsBox, "Box", "PENCILS-BOX", 14_000, "PENCIL"],
        [V.axPencilsTwin, "Two boxes", "PENCILS-TWIN", 27_000],
      ],
    },
    {
      id: P.axFolder,
      name: "Revision folder",
      category: "stationery",
      active: false,
      variants: [[V.axFolderA4, "A4", "FOLDER-A4", 7_000]],
    },
  ]),
  ...catalog(HM, CAMPUS.harmony, [
    {
      id: P.hmMusicBook,
      name: "Music practice book",
      category: "books",
      variants: [
        [V.hmBookBeginner, "Beginner", "MUSIC-BEG", 1_800],
        [V.hmBookIntermediate, "Intermediate", "MUSIC-INT", 2_200],
      ],
    },
    {
      id: P.hmCable,
      name: "Speaker cable",
      category: "kit",
      allCampuses: true,
      variants: [
        [V.hmCableShort, "1 m", "CABLE-ONE", 400, "CABLE"],
        [V.hmCableLong, "3 m", "CABLE-THREE", 1_100],
      ],
    },
    {
      id: P.hmBag,
      name: "Sheet music bag",
      category: "other",
      active: false,
      variants: [[V.hmBagCanvas, "Canvas", "BAG-CANVAS", 1_250]],
    },
  ]),
];

export const SHOP_PRODUCTS: readonly ShopProduct[] = rows.map((row) => row.product);
export const SHOP_VARIANTS: readonly ShopVariant[] = rows.flatMap((row) => row.variants);
