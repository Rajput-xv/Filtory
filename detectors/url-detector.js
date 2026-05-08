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
      this.patchHistory();
      // Emit initial state so URL-driven sites are captured on first load
      this.handler();
    }

    stop() {
      window.removeEventListener('popstate', this.handler);
      window.removeEventListener('hashchange', this.handler);
      window.removeEventListener('filtory:locationchange', this.handler);
    }

    patchHistory() {
      if (history.__filtoryPatched) return;
      const push = history.pushState, replace = history.replaceState;
      history.pushState = function () {
        const r = push.apply(this, arguments);
        window.dispatchEvent(new Event('filtory:locationchange'));
        return r;
      };
      history.replaceState = function () {
        const r = replace.apply(this, arguments);
        window.dispatchEvent(new Event('filtory:locationchange'));
        return r;
      };
      history.__filtoryPatched = true;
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
