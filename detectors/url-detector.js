(function () {
  const Filtory = (globalThis.Filtory = globalThis.Filtory || {});

  class UrlDetector {
    constructor(onChange) {
      this.onChange = onChange;
      this.lastUrl = '';
      this.handler = this.handler.bind(this);
    }

    start() {
      window.addEventListener('popstate', this.handler);
      window.addEventListener('hashchange', this.handler);
      window.addEventListener('filtory:locationchange', this.handler);
      this.injectPageHook();
      // Emit initial state so URL-driven sites are captured on first load
      this.handler();
    }

    stop() {
      window.removeEventListener('popstate', this.handler);
      window.removeEventListener('hashchange', this.handler);
      window.removeEventListener('filtory:locationchange', this.handler);
    }

    // Inject a page-world script that patches History.prototype.pushState /
    // replaceState. We can't patch them from the content script because the
    // isolated world has its own JS realm — the patch wouldn't affect the
    // page's own calls. The page-world script fires `filtory:locationchange`
    // on the window, which crosses worlds via DOM events.
    injectPageHook() {
      try {
        const url = chrome.runtime.getURL('detectors/history-hook.page.js');
        const s = document.createElement('script');
        s.src = url;
        s.async = false;
        s.onload = () => s.remove();
        (document.head || document.documentElement).appendChild(s);
      } catch {}
    }

    handler() {
      const url = location.href;
      if (url === this.lastUrl) return;
      this.lastUrl = url;
      const filters = this.extract(url);
      this.onChange({ source: 'url', filters });
    }

    extract(url) {
      try {
        const u = new URL(url);
        const out = {};
        for (const [k, v] of u.searchParams.entries()) {
          if (Filtory.normalizer && Filtory.normalizer.isBlocked(k)) continue;
          if (out[k] !== undefined) {
            out[k] = Array.isArray(out[k]) ? [...out[k], v] : [out[k], v];
          } else {
            out[k] = v;
          }
        }
        return out;
      } catch { return {}; }
    }
  }

  Filtory.UrlDetector = UrlDetector;
})();
