(function () {
  // Runs in the PAGE world. Content scripts live in an isolated JS world and
  // cannot reliably patch host objects like `history.pushState` for the page —
  // their patch only affects the isolated world, so SPA navigations triggered
  // by the page's own code go undetected. Patching from the page world fixes
  // that. We bridge back to the content script via a window event (DOM events
  // cross the isolation boundary).
  if (window.__filtoryHistoryHooked) return;
  window.__filtoryHistoryHooked = true;

  function fire() {
    try { window.dispatchEvent(new Event('filtory:locationchange')); } catch {}
  }

  const proto = window.History && window.History.prototype;
  if (proto) {
    const origPush = proto.pushState;
    const origReplace = proto.replaceState;
    if (typeof origPush === 'function') {
      proto.pushState = function () {
        const r = origPush.apply(this, arguments);
        fire();
        return r;
      };
    }
    if (typeof origReplace === 'function') {
      proto.replaceState = function () {
        const r = origReplace.apply(this, arguments);
        fire();
        return r;
      };
    }
  }

  // popstate fires natively on back/forward; no need to patch it. hashchange
  // also fires natively. We only needed to bridge pushState/replaceState.
})();
