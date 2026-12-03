import { parse, TYPE, type MessageFormatElement } from "@formatjs/icu-messageformat-parser";
import { createIntl } from "react-intl";
import { describe, expect, it } from "vitest";
import en from "../messages/en.json";
import hi from "../messages/hi.json";
import ta from "../messages/ta.json";
import { hasTranslationCatalog } from "./catalogs";
import { INSTITUTION_TYPES, MESSAGE_KEYS, TERMINOLOGY } from "./resolve";

const KEY_PATTERN = /^(common|term|[mp]\d{2})\.[a-z][A-Za-z0-9]*(\.[a-z][A-Za-z0-9]*)*$/;

function collectSampleValues(
  nodes: MessageFormatElement[],
  out: Record<string, string | number | Date>,
): void {
  for (const node of nodes) {
    if (node.type === TYPE.number || node.type === TYPE.plural) {
      out[node.value] = 3;
      if (node.type === TYPE.plural) {
        for (const opt of Object.values(node.options)) collectSampleValues(opt.value, out);
      }
    } else if (node.type === TYPE.date || node.type === TYPE.time) {
      out[node.value] = new Date("2026-01-01T00:00:00Z");
    } else if (node.type === TYPE.select) {
      out[node.value] = Object.keys(node.options)[0] ?? "other";
      for (const opt of Object.values(node.options)) collectSampleValues(opt.value, out);
    } else if (node.type === TYPE.argument) {
      out[node.value] = "sample";
    }
  }
}

function sampleValuesFor(message: string): Record<string, string | number | Date> {
  const values: Record<string, string | number | Date> = {};
  collectSampleValues(parse(message), values);
  return values;
}

describe("message keys", () => {
  it("follow <module>.<screen>.<element>, common.<element> or term.<concept>", () => {
    for (const key of MESSAGE_KEYS) expect(key, key).toMatch(KEY_PATTERN);
  });

  it("give translators a description for every English message", () => {
    for (const key of MESSAGE_KEYS) expect(en[key].description.length, key).toBeGreaterThan(10);
  });

  it("are all translated in Hindi and Tamil, with no extra keys (D42)", () => {
    expect(Object.keys(hi).sort()).toEqual([...MESSAGE_KEYS].sort());
    expect(Object.keys(ta).sort()).toEqual([...MESSAGE_KEYS].sort());
  });

  it("keep the same placeholders as English in every translation", () => {
    const names = (message: string) => Object.keys(sampleValuesFor(message)).sort().join();
    for (const [locale, catalog] of Object.entries({ hi, ta } as Record<
      string,
      Record<string, string>
    >)) {
      for (const key of MESSAGE_KEYS) {
        expect(names(catalog[key] ?? ""), `${locale} ${key}`).toBe(names(en[key].message));
      }
    }
  });

  it("ship exactly the default languages English, Hindi and Tamil (D42)", () => {
    expect(["en", "hi", "ta"].filter(hasTranslationCatalog)).toEqual(["hi", "ta"]);
    expect(Object.keys(TERMINOLOGY).sort()).toEqual(["en", "hi", "ta"]);
  });

  it("have a terminology pack for every institution type in every locale", () => {
    for (const locale of ["en", "hi", "ta"]) {
      for (const type of INSTITUTION_TYPES) {
        const pack = TERMINOLOGY[locale]?.[type];
        expect(pack, `${locale}/${type}`).toBeDefined();
        expect(Object.keys(pack ?? {}).sort(), `${locale}/${type}`).toEqual(
          MESSAGE_KEYS.filter((k) => k.startsWith("term.")).sort(),
        );
      }
    }
  });

  it("are valid ICU messages in every catalogue", () => {
    const catalogs: Record<string, Record<string, string | undefined>> = {
      en: Object.fromEntries(MESSAGE_KEYS.map((k) => [k, en[k].message])),
      hi,
      ta,
    };
    for (const [locale, messages] of Object.entries(catalogs)) {
      const errors: string[] = [];
      const intl = createIntl({
        locale,
        messages: messages as Record<string, string>,
        onError: (e) => errors.push(e.message),
      });
      for (const key of MESSAGE_KEYS) {
        intl.formatMessage({ id: key }, sampleValuesFor(en[key].message));
      }
      expect(errors, locale).toEqual([]);
    }
  });
});
