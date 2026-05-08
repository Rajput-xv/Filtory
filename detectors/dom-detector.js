(function () {
  const Filtory = (globalThis.Filtory = globalThis.Filtory || {});

  const FILTER_CONTAINER_RE = /(filter|facet|refinement|sidebar|sort|category|toolbar)/i;
  const SKIP_NAME_RE = /^(q|query|search|searchbar|login|signup|password|email|username|user|name|message|comment)$/i;
  const ALLOWED_INPUT_TYPES = new Set(['checkbox', 'radio', 'range', 'text', 'search', 'number', 'date', 'color']);

  class DomDetector {
    constructor(onChange) {
      this.onChange = onChange;
      this.state = {};
      this.handler = this.handler.bind(this);
      this.timer = null;
    }

    start() {
      document.addEventListener('change', this.handler, true);
      document.addEventListener('input', this.handler, true);
    }

    stop() {
      document.removeEventListener('change', this.handler, true);
      document.removeEventListener('input', this.handler, true);
    }

    // Called on URL navigation — discard accumulated state so we never carry
    // filter keys from a previous page into the next snapshot.
    reset() {
      this.state = {};
      clearTimeout(this.timer);
    }

    handler(e) {
      const el = e.target;
      if (!el || !(el instanceof HTMLElement)) return;
      if (!this.isFilterElement(el)) return;

      const key = this.keyOf(el);
      if (!key) return;
      if (Filtory.normalizer && Filtory.normalizer.isBlocked(key)) return;

      const value = this.valueOf(el);
      if (value === null || value === undefined || value === '') {
        delete this.state[key];
      } else {
        this.state[key] = value;
      }
      this.flush();
    }

    isFilterElement(el) {
      const tag = el.tagName;
      const ok =
        tag === 'SELECT' ||
        (tag === 'INPUT' && ALLOWED_INPUT_TYPES.has(el.type)) ||
        tag === 'TEXTAREA';
      if (!ok) return false;

      if (el.name && SKIP_NAME_RE.test(el.name)) return false;

      let p = el;
      for (let i = 0; i < 8 && p; i++) {
        const cls = (typeof p.className === 'string') ? p.className : (p.className && p.className.baseVal) || '';
        const id = p.id || '';
        const role = p.getAttribute ? (p.getAttribute('role') || '') : '';
        if (FILTER_CONTAINER_RE.test(cls) || FILTER_CONTAINER_RE.test(id) || /search|filter|listbox|group/.test(role)) {
          return true;
        }
        p = p.parentElement;
      }
      return el.tagName === 'SELECT' || el.type === 'checkbox' || el.type === 'radio' || el.type === 'range';
    }

    keyOf(el) {
      return el.name || el.id ||
        (el.getAttribute && (el.getAttribute('data-name') || el.getAttribute('aria-label'))) ||
        null;
    }

    valueOf(el) {
      if (el.tagName === 'SELECT') {
        if (el.multiple) {
          const vals = [...el.selectedOptions].map(o => o.value);
          return vals.length ? vals : null;
        }
        return el.value || null;
      }
      if (el.tagName === 'INPUT') {
        if (el.type === 'checkbox') return el.checked ? (el.value && el.value !== 'on' ? el.value : 'true') : null;
        if (el.type === 'radio') return el.checked ? el.value : null;
        return el.value || null;
      }
      return el.value || null;
    }

    flush() {
      clearTimeout(this.timer);
      this.timer = setTimeout(() => {
        this.onChange({ source: 'dom', filters: { ...this.state } });
      }, 500);
    }
  }

  Filtory.DomDetector = DomDetector;
})();
