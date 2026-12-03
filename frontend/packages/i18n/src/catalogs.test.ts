import { describe, expect, it } from "vitest";
import en from "../messages/en.json";
import {
  hasTranslationCatalog,
  loadCatalog,
  loadedCatalog,
  loadDescriptions,
  SOURCE_MESSAGES,
} from "./catalogs";

describe("language catalogues", () => {
  it("makes bundled translations available to synchronous consumers before any import request", () => {
    expect(loadedCatalog("ta")?.["common.save"]).toBe("சேமி");
    expect(loadedCatalog("hi")?.["common.save"]).toBe("सहेजें");
  });

  it("exposes English messages and translator notes as separate flat maps", async () => {
    expect(await loadCatalog("en")).toBe(SOURCE_MESSAGES);
    const notes = loadDescriptions();
    expect(loadDescriptions()).toBe(notes);
    const descriptions = await notes;
    expect(SOURCE_MESSAGES).toEqual(
      Object.fromEntries(Object.entries(en).map(([key, entry]) => [key, entry.message])),
    );
    expect(descriptions).toEqual(
      Object.fromEntries(Object.entries(en).map(([key, entry]) => [key, entry.description])),
    );
  });

  it("shares one promise per translated language and falls back to English for an unknown base", async () => {
    const hindi = loadCatalog("hi");
    const tamil = loadCatalog("ta");
    expect(loadCatalog("hi")).toBe(hindi);
    expect((await hindi)["common.save"]).toBe("सहेजें");
    expect((await tamil)["common.save"]).toBe("சேமி");
    expect(loadCatalog("ta")).toBe(tamil);
    expect(hasTranslationCatalog("fr")).toBe(false);
    expect(await loadCatalog("fr")).toBe(SOURCE_MESSAGES);
  });
});
