(function () {
  const Filtory = (globalThis.Filtory = globalThis.Filtory || {});

  const BLOCKED_KEYS = [
    // Pagination
    /^page$/i, /^p$/i, /^offset$/i, /^limit$/i, /^cursor$/i, /^skip$/i, /^start$/i, /^pageSize$/i,

    // Tracking / referral
    /^utm_/i, /^ref$/i, /^referrer$/i, /^source$/i, /^src$/i,
    /^fbclid$/i, /^gclid$/i, /^msclkid$/i, /^yclid$/i, /^dclid$/i, /^_ga$/i, /^_gl$/i,

    // Auth / session
    /^sid$/i, /^session/i, /^token$/i, /^csrf/i, /^auth/i, /^xsrf/i, /^api_?key$/i, /^bearer$/i,

    // Time / created-at / cache busters — any of these can tick every request and
    // make otherwise-identical filter sets look unique. Block them aggressively.
    /^_$/, /^__/, /^_t$/i, /^t$/i, /^ts$/i, /^tm$/i,
    /^time(stamp)?$/i, /^datetime$/i, /^date$/i, /^now$/i,
    /^created$/i, /^created[_-]?at$/i, /^createdOn$/i,
    /^updated$/i, /^updated[_-]?at$/i, /^updatedOn$/i,
    /^modified$/i, /^modified[_-]?at$/i, /^modifiedOn$/i,
    /^expires?$/i, /^expir[ye]$/i,
    /^cb$/i, /^bust$/i, /^nocache$/i, /^cache$/i, /^v_?$/i, /^ver$/i, /^version$/i,

    // Random / nonce / IDs that change per request
    /^r$/i, /^rand(om)?$/i, /^nonce$/i, /^seed$/i, /^salt$/i,
    /^uuid$/i, /^guid$/i,
    /^request[_-]?id$/i, /^trace[_-]?id$/i, /^correlation[_-]?id$/i,
    /^client[_-]?id$/i, /^visitor[_-]?id$/i, /^device[_-]?id$/i, /^anon[_-]?id$/i,
    /^anonymousid$/i, /^useragent$/i
  ];

  function isBlocked(key) {
    if (!key) return true;
    return BLOCKED_KEYS.some(rx => rx.test(key));
  }

  function cleanFilters(obj) {
    const out = {};
    for (const [k, v] of Object.entries(obj || {})) {
      if (isBlocked(k)) continue;
      if (v === '' || v === null || v === undefined) continue;
      if (Array.isArray(v)) {
        const clean = v.filter(x => x !== '' && x !== null && x !== undefined);
        if (clean.length === 0) continue;
        out[k] = clean.length === 1 ? String(clean[0]) : clean.map(String).sort();
      } else {
        out[k] = String(v);
      }
    }
    return out;
  }

  function merge(partials) {
    const filters = {};
    const sources = new Set();
    for (const p of partials || []) {
      if (!p || !p.filters) continue;
      let contributed = false;
      for (const [k, v] of Object.entries(p.filters)) {
        if (filters[k] === undefined) {
          filters[k] = v;
          contributed = true;
        }
      }
      // Only credit a source if it actually contributed a key. Otherwise an
      // empty DOM/XHR partial would lie about being part of the state.
      if (contributed) sources.add(p.source);
    }
    return {
      filters: cleanFilters(filters),
      sources: [...sources],
      timestamp: Date.now(),
      url: typeof location !== 'undefined' ? location.href : ''
    };
  }

  Filtory.normalizer = { merge, cleanFilters, isBlocked };
})();
