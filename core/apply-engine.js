(function () {
  const Filtory = (globalThis.Filtory = globalThis.Filtory || {});

  async function apply(state) {
    if (!state || !state.filters) return { ok: false, error: 'No state to apply' };

    // Primary strategy: navigate to the URL captured at the time the state was
    // recorded. This is the literal "url pattern" — restoring becomes a single
    // navigation rather than a synthesis of params, so we never accidentally
    // inherit anything from the current URL (filters from a different state,
    // pagination, hashes, etc.).
    if (state.url) {
      const r = applyUrlDirect(state.url);
      if (r.applied || r.reason === 'same-url') {
        return { ok: true, strategies: [r] };
      }
      // Fall through only if direct URL nav failed (cross-origin, malformed URL).
    }

    // Fallback: site is purely client-side (no URL change on filter), or the
    // saved entry pre-dates the url-pattern field. Reconstruct from filters.
    const sources = state.sources || [];
    const results = [];
    const hasDom = sources.includes('dom') || sources.includes('mutation');

    if (hasDom) results.push(applyDom(state.filters));
    if (sources.includes('url') || sources.length === 0) {
      results.push(applyUrlReconstruct(state.filters, sources.length <= 1));
    }
    return { ok: true, strategies: results };
  }

  // Direct navigation to a saved URL. Same-origin only, to avoid surprising
  // jumps to a different host.
  function applyUrlDirect(savedUrl) {
    try {
      const target = new URL(savedUrl, location.href);
      const current = new URL(location.href);
      if (target.origin !== current.origin) {
        return { strategy: 'url-direct', applied: false, error: 'cross-origin' };
      }
      if (target.href === current.href) {
        return { strategy: 'url-direct', applied: false, reason: 'same-url' };
      }
      location.assign(target.href);
      return { strategy: 'url-direct', applied: true, target: target.href };
    } catch (e) {
      return { strategy: 'url-direct', applied: false, error: String(e) };
    }
  }

  // Fallback: build a URL from saved filters, stripping current non-blocked
  // params so we never merge the current state into the saved one.
  function applyUrlReconstruct(filters, fullReload) {
    try {
      const url = new URL(location.href);
      const params = url.searchParams;
      const isBlocked = (Filtory.normalizer && Filtory.normalizer.isBlocked) || (() => false);

      const toRemove = [];
      for (const k of params.keys()) if (!isBlocked(k)) toRemove.push(k);
      for (const k of toRemove) params.delete(k);

      for (const k of Object.keys(filters)) {
        const v = filters[k];
        if (Array.isArray(v)) {
          for (const item of v) params.append(k, String(item));
        } else {
          params.set(k, String(v));
        }
      }

      const target = url.toString();
      if (target === location.href) return { strategy: 'url-reconstruct', applied: false, reason: 'no change' };

      if (fullReload) location.assign(target);
      else { history.pushState({}, '', target); window.dispatchEvent(new Event('popstate')); }
      return { strategy: 'url-reconstruct', applied: true, target };
    } catch (e) {
      return { strategy: 'url-reconstruct', applied: false, error: String(e) };
    }
  }

  function applyDom(filters) {
    const applied = [];
    const missed = [];
    for (const [key, value] of Object.entries(filters)) {
      const els = findElements(key);
      let didOne = false;
      for (const el of els) {
        if (setElementValue(el, value)) { didOne = true; }
      }
      if (didOne) applied.push(key);
      else missed.push(key);
    }
    return { strategy: 'dom', applied, missed };
  }

  function findElements(key) {
    const safe = (window.CSS && CSS.escape) ? CSS.escape(key) : key.replace(/["\\]/g, '\\$&');
    const selectors = [
      `[name="${safe}"]`,
      `#${safe}`,
      `[data-filter="${safe}"]`,
      `[data-name="${safe}"]`,
      `[aria-label="${key.replace(/"/g, '\\"')}"]`
    ];
    const set = new Set();
    for (const sel of selectors) {
      try { document.querySelectorAll(sel).forEach(e => set.add(e)); } catch {}
    }
    return [...set];
  }

  function setElementValue(el, value) {
    try {
      const tag = el.tagName;
      if (tag === 'SELECT') {
        const target = String(value);
        if (el.multiple && Array.isArray(value)) {
          const want = new Set(value.map(String));
          for (const opt of el.options) opt.selected = want.has(opt.value);
        } else {
          el.value = target;
        }
        fire(el, 'input'); fire(el, 'change');
        return true;
      }
      if (tag === 'INPUT') {
        const t = el.type;
        if (t === 'checkbox') {
          const desired = isTruthy(value);
          if (el.checked !== desired) {
            el.checked = desired;
            fire(el, 'change');
            try { el.click(); } catch {}
          }
          return true;
        }
        if (t === 'radio') {
          if (String(el.value) === String(value)) {
            el.checked = true;
            fire(el, 'change');
            return true;
          }
          return false;
        }
        el.value = String(value);
        fire(el, 'input'); fire(el, 'change');
        return true;
      }
      if (tag === 'TEXTAREA') {
        el.value = String(value);
        fire(el, 'input'); fire(el, 'change');
        return true;
      }
    } catch { return false; }
    return false;
  }

  function fire(el, type) {
    try { el.dispatchEvent(new Event(type, { bubbles: true })); } catch {}
  }

  function isTruthy(v) {
    if (v === true) return true;
    if (v === false) return false;
    const s = String(v).toLowerCase();
    return s === 'true' || s === '1' || s === 'on' || s === 'yes';
  }

  Filtory.apply = { apply };
})();
