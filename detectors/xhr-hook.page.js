(function () {
  if (window.__filtoryXhrHooked) return;
  window.__filtoryXhrHooked = true;

  // Drop obvious analytics, ad, and telemetry endpoints. Filter APIs never
  // live on these hosts/paths, and skipping them avoids flooding postMessage
  // with thousands of irrelevant beacons on a typical page.
  const SKIP_HOST_RE = /(googleadservices|googlesyndication|doubleclick|google-analytics|googletagmanager|googletagservices|adsystem|adservice|adsrvr|adnxs|criteo|taboola|outbrain|facebook\.com\/tr|connect\.facebook|hotjar|mixpanel|segment\.io|amplitude|sentry\.io|bugsnag|newrelic|fullstory|datadoghq|cloudflareinsights|clarity\.ms|optimizely|launchdarkly|intercom|usercentrics|onetrust)/i;
  const SKIP_PATH_RE = /(\/(beacon|pixel|collect|track|telemetry|metrics|log|logs|rum|csp-report|conversion)\b|\.gif$|\.png\?)/i;

  function shouldSkip(url) {
    if (!url) return true;
    if (SKIP_HOST_RE.test(url)) return true;
    if (SKIP_PATH_RE.test(url)) return true;
    return false;
  }

  function send(url, body) {
    if (shouldSkip(url)) return;
    try {
      const safeBody = (typeof body === 'string' && body.length < 8192) ? body : null;
      window.postMessage({ __filtory: 'xhr', url: String(url), body: safeBody }, '*');
    } catch {}
  }

  // ── fetch ──
  const origFetch = window.fetch;
  if (typeof origFetch === 'function') {
    const wrappedFetch = function fetch(input, init) {
      try {
        const url = typeof input === 'string' ? input : (input && input.url) || '';
        if (!shouldSkip(url)) send(url, init && init.body);
      } catch {}
      return Reflect.apply(origFetch, this, arguments);
    };
    // Preserve identity hints so devtools/libraries that check fetch see something close to the original
    try { Object.defineProperty(wrappedFetch, 'name', { value: 'fetch' }); } catch {}
    try { Object.defineProperty(wrappedFetch, 'length', { value: origFetch.length }); } catch {}
    try { wrappedFetch.toString = () => origFetch.toString(); } catch {}
    window.fetch = wrappedFetch;
  }

  // ── XMLHttpRequest ──
  const X = window.XMLHttpRequest;
  if (X && X.prototype) {
    const open = X.prototype.open;
    const xsend = X.prototype.send;

    X.prototype.open = function (method, url) {
      try { this.__filtoryUrl = url; } catch {}
      return Reflect.apply(open, this, arguments);
    };
    X.prototype.send = function (body) {
      try {
        const url = this.__filtoryUrl || '';
        if (!shouldSkip(url)) send(url, body);
      } catch {}
      return Reflect.apply(xsend, this, arguments);
    };
  }
})();
