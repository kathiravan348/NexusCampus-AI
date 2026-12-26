import { hasLocation, type RouteStop } from "@nexus/contracts";

/** The nearest stop that has a place. */
export function closestStop(
  routeStops: readonly RouteStop[],
  latitude: number,
  longitude: number,
): RouteStop | null {
  const stops = routeStops.filter(hasLocation);
  if (stops.length === 0) return null;
  const cosLat = Math.cos((latitude * Math.PI) / 180);
  let best = stops[0]!;
  let bestDist = Number.POSITIVE_INFINITY;
  for (const stop of stops) {
    const dLat = stop.latitude - latitude;
    const dLon = (stop.longitude - longitude) * cosLat;
    const dist = dLat * dLat + dLon * dLon;
    if (dist < bestDist) {
      bestDist = dist;
      best = stop;
    }
  }
  return best;
}
