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

  // Reject keys that look like URL fragments, file paths, or anything obviously
  // not a filter parameter name. DOM/Mutation detectors derive keys from
  // human-facing labels like "Brand / Manufacturer" or "Category Filter", so
  // whitespace and slashes ARE legal. We only block keys that contain a URL
  // protocol marker, start/end with whitespace, or are pathologically long.
  function isValidKey(k) {
    if (!k || typeof k !== 'string') return false;
    if (k.length > 80) return false;
    if (/:\/\//.test(k)) return false;          // contains "://" → URL fragment
    if (/^\s|\s$/.test(k)) return false;        // leading/trailing whitespace
    if (/^\.|\.{2,}/.test(k)) return false;     // starts with dot or contains ".."
    if (/[<>"{}|^`\\]/.test(k)) return false;   // exotic punctuation never used in filter keys
    return true;
  }

  // Reject values that look like URLs, stack traces, code, or anything too
  // long to be a filter selection. A user-selected filter is a category name,
  // a number, a hex color — never a multi-line blob.
  function isValidValue(v) {
    if (v === null || v === undefined || v === '') return false;
    const s = String(v);
    if (s.length > 256) return false;
    if (/\n|\r/.test(s)) return false;
    if (/^[a-z]+:\/\//i.test(s)) return false;        // urls (file://, http://, about:// etc.)
    if (/^(file|about|chrome|chrome-extension|moz-extension):/i.test(s)) return false;
    if (/<anonymous>|\)\s*at\s|\.js:\d+|webpack:|\.next\/|node_modules\//.test(s)) return false; // stack traces / chunk paths
    return true;
  }

  function cleanFilters(obj) {
    const out = {};
    for (const [k, v] of Object.entries(obj || {})) {
      if (isBlocked(k) || !isValidKey(k)) continue;
      if (Array.isArray(v)) {
        const clean = v.filter(isValidValue).map(String);
        if (clean.length === 0) continue;
        out[k] = clean.length === 1 ? clean[0] : clean.slice().sort();
      } else if (isValidValue(v)) {
        out[k] = String(v);
      }
    }
    return out;
  }

  function merge(partials) {
    // Track which sources contributed each key — we use this for the per-entry
    // "source" badge in the popup, and to decide which restore strategy to use.
    //
    // We DO NOT drop XHR-only keys here. Some sites filter entirely through API
    // calls (headless filtering), so XHR is sometimes the only signal we have.
    // Junk XHR keys (analytics beacons, chunk loads, stack traces) are already
    // filtered out by:
    //   1. xhr-detector's origin + path heuristic (cross-origin URLs are
    //      ignored unless the path matches /api|search|catalog|product|filter/).
    //   2. cleanFilters() below — isBlocked() strips known tracking/cache keys,
    //      isValidKey()/isValidValue() rejects URL fragments, stack traces, and
    //      anything pathologically long.
    const filters = {};
    const keySources = {};
    for (const p of partials || []) {
      if (!p || !p.filters) continue;
      for (const [k, v] of Object.entries(p.filters)) {
        if (filters[k] === undefined) filters[k] = v;
        (keySources[k] = keySources[k] || new Set()).add(p.source);
      }
    }

    const cleaned = cleanFilters(filters);

    // Only credit a source if at least one of its keys survived the clean-up.
    // An empty DOM partial shouldn't lie about being part of the state.
    const sources = new Set();
    for (const k of Object.keys(cleaned)) {
      for (const s of (keySources[k] || [])) sources.add(s);
    }

    return {
      filters: cleaned,
      sources: [...sources],
      timestamp: Date.now(),
      url: typeof location !== 'undefined' ? location.href : ''
    };
  }

  Filtory.normalizer = { merge, cleanFilters, isBlocked };
})();
