(function () {
  const Filtory = (globalThis.Filtory = globalThis.Filtory || {});

  class XhrDetector {
    constructor(onChange) {
      this.onChange = onChange;
      this.state = {};
      this.timer = null;
      this.listener = this.listener.bind(this);
    }

    start() {
      this.inject();
      window.addEventListener('message', this.listener);
    }

    stop() {
      window.removeEventListener('message', this.listener);
    }

    reset() {
      this.state = {};
      clearTimeout(this.timer);
    }

    inject() {
      try {
        const url = chrome.runtime.getURL('detectors/xhr-hook.page.js');
        const s = document.createElement('script');
        s.src = url;
        s.async = false;
        s.onload = () => s.remove();
        (document.head || document.documentElement).appendChild(s);
      } catch {}
    }

    listener(e) {
      if (e.source !== window) return;
      const data = e.data;
      if (!data || data.__filtory !== 'xhr') return;
      this.ingest(data.url, data.body);
    }

    ingest(url, body) {
      try {
        const u = new URL(url, location.href);
        // Only consider same-origin or known API patterns to avoid noise
        if (u.origin !== location.origin && !/(api|search|catalog|product|filter)/i.test(u.pathname)) return;

        for (const [k, v] of u.searchParams.entries()) {
          if (Filtory.normalizer && Filtory.normalizer.isBlocked(k)) continue;
          this.merge(k, v);
        }
      } catch {}

      if (body && typeof body === 'string') {
        if (body.startsWith('{') || body.startsWith('[')) {
          try {
            const obj = JSON.parse(body);
            this.flatten(obj);
          } catch {}
        } else {
          try {
            const params = new URLSearchParams(body);
            for (const [k, v] of params.entries()) {
              if (Filtory.normalizer && Filtory.normalizer.isBlocked(k)) continue;
              this.merge(k, v);
            }
          } catch {}
        }
      }
      this.flush();
    }

    merge(k, v) {
      if (this.state[k] === undefined) {
        this.state[k] = v;
      } else if (Array.isArray(this.state[k])) {
        if (!this.state[k].includes(v)) this.state[k].push(v);
      } else if (this.state[k] !== v) {
        this.state[k] = [this.state[k], v];
      }
    }

    flatten(obj, depth) {
      depth = depth || 0;
      if (depth > 2 || obj === null || typeof obj !== 'object') return;
      for (const [k, v] of Object.entries(obj)) {
        if (Filtory.normalizer && Filtory.normalizer.isBlocked(k)) continue;
        if (v == null) continue;
        if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') {
          this.merge(k, v);
        } else if (Array.isArray(v) && v.every(x => typeof x !== 'object')) {
          this.state[k] = v.map(String);
        } else if (typeof v === 'object') {
          this.flatten(v, depth + 1);
        }
      }
    }

    flush() {
      clearTimeout(this.timer);
      this.timer = setTimeout(() => {
        this.onChange({ source: 'xhr', filters: { ...this.state } });
      }, 800);
    }
  }

  Filtory.XhrDetector = XhrDetector;
})();
