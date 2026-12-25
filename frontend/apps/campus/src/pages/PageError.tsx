import { RouteError } from "./RouteError";

/** The same notice where the frame of the app did not load either, so it brings its own main area. */
export function PageError() {
  return (
    <main id="main-content">
      <RouteError />
    </main>
  );
}
