import { I18nProvider } from "@nexus/i18n";
import { BI_DATASETS } from "@nexus/mocks";
import { renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { useFieldLabel, useSourceName } from "./shared";

describe("names in reports", () => {
  it("has a text for every data source and field", () => {
    const { result } = renderHook(() => ({ field: useFieldLabel(), source: useSourceName() }), {
      wrapper: ({ children }) => <I18nProvider locale="en">{children}</I18nProvider>,
    });
    for (const { code, name, fields } of BI_DATASETS) {
      expect(result.current.source({ code, name: "" })).toBe(name);
      for (const { key } of fields) expect(result.current.field(key), key).not.toBe(key);
    }
  });
});
