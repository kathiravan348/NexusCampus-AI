import { addProtocol, Map, Marker, NavigationControl, setWorkerUrl } from "maplibre-gl";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import "maplibre-gl/dist/maplibre-gl.css";
import { Protocol } from "pmtiles";

// The worker is shipped as it is: bundling it again breaks it ("e is not defined"), and then no map is drawn.
/** The map library, loaded only when a map is really shown (NEX-875). Nothing here asks another server. */
setWorkerUrl(workerUrl);
const protocol = new Protocol();
addProtocol("pmtiles", protocol.tile);

export { Map, Marker, NavigationControl };
