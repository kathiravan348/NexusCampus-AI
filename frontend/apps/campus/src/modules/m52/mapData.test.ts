import { afterEach, expect, it, vi } from "vitest";
import { MAP_FILE, mapInstalled, mapStyle, parsePlace, roundPlace, splitPair } from "./mapData";

afterEach(() => vi.unstubAllGlobals());

it("reads typed coordinates and treats two empty fields as not set", () => {
  expect(parsePlace(" 12.97 ", "77.59")).toEqual({ latitude: 12.97, longitude: 77.59 });
  expect(parsePlace("", " ")).toEqual({ latitude: 0, longitude: 0 });
  for (const [lat, lon] of [
    ["12", ""],
    ["", "77"],
    ["91", "0"],
    ["0", "-181"],
    ["north", "1"],
  ])
    expect(parsePlace(lat!, lon!)).toBeNull();
  expect(splitPair("12.97, -77.59")).toEqual(["12.97", "-77.59"]);
  expect(splitPair("12.97")).toBeNull();
  expect(roundPlace(12.123456789)).toBe(12.123457);
});

it("finds map data only when the server sends the start of a map file in parts", async () => {
  const answer = (body: string, status: number) =>
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(body, { status })));
  answer("PMTiles", 206);
  expect(await mapInstalled()).toBe(true);
  answer("<!DOCTYPE html>", 200);
  expect(await mapInstalled()).toBe(false);
  answer("PMTiles", 200);
  expect(await mapInstalled()).toBe(false);
  answer("", 404);
  expect(await mapInstalled()).toBe(false);
});

it("asks only this installation for map data and draws names with local fonts", () => {
  const style = mapStyle((name) => name, "ta");
  expect(style.sources["region"]).toEqual({
    type: "vector",
    url: `pmtiles://${location.origin}${MAP_FILE}`,
  });
  expect(style.glyphs).toBeUndefined();
  expect(style.sprite).toBeUndefined();
  expect(JSON.stringify(style).match(/https?:\/\/[^/"]+/g)).toEqual([location.origin]);
});
