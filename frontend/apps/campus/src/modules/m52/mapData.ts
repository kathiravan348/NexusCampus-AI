import type { StyleSpecification } from "maplibre-gl";

/** The map data of this installation (D315): one OpenStreetMap extract, served by our own web server. */
export const MAP_FILE = "/maps/region.pmtiles";
const MAGIC = "PMTiles";

export interface Place {
  readonly latitude: number;
  readonly longitude: number;
}

/** Whether this installation has map data. A web server without it may answer with the app's own page. */
export async function mapInstalled(signal?: AbortSignal): Promise<boolean> {
  try {
    const answer = await fetch(MAP_FILE, {
      headers: { Range: `bytes=0-${MAGIC.length - 1}` },
      credentials: "same-origin",
      ...(signal ? { signal } : {}),
    });
    // Only a server that sends parts of the file will do: the whole file can be gigabytes.
    if (answer.status !== 206) {
      await answer.body?.cancel();
      return false;
    }
    return (await answer.text()) === MAGIC;
  } catch {
    return false;
  }
}

const inRange = (value: number, limit: number) =>
  Number.isFinite(value) && Math.abs(value) <= limit;

/** Typed coordinates. Both empty means "not set yet", which is stored as 0, 0. `null`: they are not a place. */
export function parsePlace(latitude: string, longitude: string): Place | null {
  const [lat, lon] = [latitude.trim(), longitude.trim()];
  if (!lat && !lon) return { latitude: 0, longitude: 0 };
  if (!lat || !lon) return null;
  const place = { latitude: Number(lat), longitude: Number(lon) };
  return inRange(place.latitude, 90) && inRange(place.longitude, 180) ? place : null;
}

/** A pair copied from another map ("12.97, 77.59") pasted in one field fills both. */
export function splitPair(text: string): readonly [string, string] | null {
  const found = /^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$/.exec(text);
  return found ? [found[1]!, found[2]!] : null;
}

/** About 10 cm: more digits than that say nothing about a bus stop. */
export const roundPlace = (value: number) => Math.round(value * 1e6) / 1e6;

/** Map colours and font come from the theme, so the map follows the institution's look and dark mode. */
export function mapStyle(token: (name: string) => string, language: string): StyleSpecification {
  const source = "region";
  const name = ["coalesce", ["get", `name:${language}`], ["get", "name"]];
  const text = {
    "text-field": name,
    "text-font": [token("--font-sans") || "sans-serif"],
  };
  const ink = {
    "text-color": token("--text-secondary"),
    "text-halo-color": token("--bg-surface"),
    "text-halo-width": 1.5,
  };
  return {
    version: 8,
    sources: {
      [source]: { type: "vector", url: `pmtiles://${globalThis.location.origin}${MAP_FILE}` },
    },
    layers: [
      { id: "ground", type: "background", paint: { "background-color": token("--bg-ground") } },
      {
        id: "earth",
        type: "fill",
        source,
        "source-layer": "earth",
        paint: { "fill-color": token("--bg-surface") },
      },
      {
        id: "water",
        type: "fill",
        source,
        "source-layer": "water",
        filter: ["==", ["geometry-type"], "Polygon"],
        paint: { "fill-color": token("--info-subtle") },
      },
      {
        id: "buildings",
        type: "fill",
        source,
        "source-layer": "buildings",
        minzoom: 14,
        paint: { "fill-color": token("--bg-raised") },
      },
      {
        id: "roads",
        type: "line",
        source,
        "source-layer": "roads",
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-color": token("--border-strong"),
          "line-opacity": 0.6,
          "line-width": ["interpolate", ["exponential", 1.6], ["zoom"], 8, 0.4, 14, 2, 18, 12],
        },
      },
      {
        id: "road-names",
        type: "symbol",
        source,
        "source-layer": "roads",
        minzoom: 14,
        layout: { ...text, "symbol-placement": "line", "text-size": 12 },
        paint: ink,
      },
      {
        id: "place-names",
        type: "symbol",
        source,
        "source-layer": "places",
        layout: { ...text, "text-size": 14 },
        paint: ink,
      },
    ],
  } as StyleSpecification;
}
