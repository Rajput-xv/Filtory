(function () {
  const Filtory = (globalThis.Filtory = globalThis.Filtory || {});

  const FILTER_RE = /(filter|facet|refinement|chip|tag|toggle|pill|swatch)/i;
  const ATTRS = ['aria-selected', 'aria-checked', 'aria-pressed', 'data-selected', 'data-active', 'data-state'];

  class MutationDetector {
    constructor(onChange) {
      this.onChange = onChange;
      this.observer = null;
      this.timer = null;
      this.state = {};
    }

    start() {
      if (this.observer || !document.documentElement) return;
      this.observer = new MutationObserver(muts => this.handle(muts));
      this.observer.observe(document.documentElement, {
        subtree: true,
        attributes: true,
        attributeFilter: ATTRS
      });
    }

    stop() {
      if (this.observer) { this.observer.disconnect(); this.observer = null; }
    }

    reset() {
      this.state = {};
      clearTimeout(this.timer);
    }

    handle(muts) {
      let changed = false;
      for (const m of muts) {
        if (m.type !== 'attributes') continue;
        const el = m.target;
        if (!(el instanceof HTMLElement)) continue;
        if (!this.looksLikeFilter(el)) continue;

        const key = this.keyOf(el);
        if (!key) continue;
        if (Filtory.normalizer && Filtory.normalizer.isBlocked(key)) continue;

        const label = (el.textContent || '').trim().slice(0, 80);
        if (!label) continue;
        const active = this.isActive(el);

        if (active) {
          const cur = this.state[key];
          const arr = Array.isArray(cur) ? cur : (cur ? [cur] : []);
          if (!arr.includes(label)) {
            arr.push(label);
            this.state[key] = arr.length === 1 ? arr[0] : arr;
            changed = true;
          }
        } else if (this.state[key]) {
          const cur = this.state[key];
          const arr = Array.isArray(cur) ? cur : [cur];
          const next = arr.filter(v => v !== label);
          if (next.length === 0) delete this.state[key];
          else this.state[key] = next.length === 1 ? next[0] : next;
          changed = true;
        }
      }
      if (changed) this.flush();
    }

    looksLikeFilter(el) {
      let p = el;
      for (let i = 0; i < 6 && p; i++) {
        const cls = (typeof p.className === 'string') ? p.className : (p.className && p.className.baseVal) || '';
        if (FILTER_RE.test(cls)) return true;
        p = p.parentElement;
      }
      return false;
    }

    keyOf(el) {
      let p = el.parentElement;
      for (let i = 0; i < 6 && p; i++) {
        const aria = p.getAttribute && p.getAttribute('aria-label');
        if (aria && aria.length > 1 && aria.length < 60) return aria;
        const heading = p.querySelector && p.querySelector('h1,h2,h3,h4,h5,h6,[role="heading"]');
        if (heading && heading.textContent) {
          const t = heading.textContent.trim();
          if (t && t.length < 60) return t;
        }
        p = p.parentElement;
      }
      return 'filter';
    }

    isActive(el) {
      return el.getAttribute('aria-selected') === 'true' ||
             el.getAttribute('aria-checked') === 'true' ||
             el.getAttribute('aria-pressed') === 'true' ||
             el.getAttribute('data-selected') === 'true' ||
             el.getAttribute('data-active') === 'true' ||
             el.getAttribute('data-state') === 'on' ||
             el.getAttribute('data-state') === 'checked';
    }

    flush() {
      clearTimeout(this.timer);
      this.timer = setTimeout(() => {
        this.onChange({ source: 'mutation', filters: { ...this.state } });
      }, 500);
    }
  }

  Filtory.MutationDetector = MutationDetector;
})();
