/* global HTMLScriptElement, addEventListener, location, sessionStorage */
/**
 * Runs before the app (D282): when the browser drops the start script, the page would stay blank. Reload once by
 * itself; a second failure in a row is left alone, so there is never a reload loop. The control app uses this folder too.
 */
(function () {
  var KEY = "nexus.boot.retried";

  function retry() {
    try {
      if (sessionStorage.getItem(KEY) !== null) return;
      sessionStorage.setItem(KEY, "1");
    } catch {
      return; // Without storage a loop could not be stopped.
    }
    location.reload();
  }

  addEventListener(
    "error",
    function (event) {
      var target = event.target;
      if (target instanceof HTMLScriptElement && target.type === "module") retry();
    },
    true, // Load errors of elements do not bubble.
  );
  addEventListener("nexus:boot-failed", retry);
  addEventListener("nexus:boot-ready", function () {
    try {
      sessionStorage.removeItem(KEY);
    } catch {
      // Nothing was stored.
    }
  });
})();
