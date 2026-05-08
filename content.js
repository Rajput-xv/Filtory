(function () {
  const Filtory = globalThis.Filtory;
  if (!Filtory || !Filtory.normalizer) return;
  if (window.__filtoryContent) return;
  window.__filtoryContent = true;

  // Only run in top frame for now — iframes are too noisy and content scripts in
  // them often have nothing useful (analytics, ads). Remove this guard if a real
  // site needs iframe filter capture.
  const isTopFrame = window === window.top;

  const partials = {};
  let pushTimer = null;
  let recording = true;

  function onDetect(payload) {
    if (!recording) return;
    if (!payload || !payload.source) return;
    partials[payload.source] = payload;
    schedulePush();
  }

  function schedulePush() {
    clearTimeout(pushTimer);
    pushTimer = setTimeout(() => {
      const merged = Filtory.normalizer.merge(Object.values(partials));
      if (Object.keys(merged.filters).length === 0) return;
      try {
        chrome.runtime.sendMessage({ action: 'FILTER_CHANGED', state: merged }, () => void chrome.runtime.lastError);
      } catch {}
    }, 400);
  }

  function getCurrent() {
    return Filtory.normalizer.merge(Object.values(partials));
  }

  const detectors = [];
  if (isTopFrame) {
    if (Filtory.UrlDetector) detectors.push(new Filtory.UrlDetector(onDetect));
    if (Filtory.DomDetector) detectors.push(new Filtory.DomDetector(onDetect));
    if (Filtory.MutationDetector) detectors.push(new Filtory.MutationDetector(onDetect));
    if (Filtory.XhrDetector) detectors.push(new Filtory.XhrDetector(onDetect));
  }

  // On any URL navigation, discard accumulated DOM/Mutation/XHR state. The URL
  // detector re-emits for the new URL on its own; everything else needs to be
  // wiped or it bleeds keys from the previous page into the next snapshot.
  let lastSeenUrl = location.href;
  function resetOnNav() {
    if (location.href === lastSeenUrl) return;
    lastSeenUrl = location.href;
    delete partials.dom;
    delete partials.mutation;
    delete partials.xhr;
    for (const d of detectors) {
      try { if (typeof d.reset === 'function') d.reset(); } catch {}
    }
  }
  window.addEventListener('popstate', resetOnNav);
  window.addEventListener('hashchange', resetOnNav);
  window.addEventListener('filtory:locationchange', resetOnNav);

  // Init settings, then start
  (async () => {
    try {
      const r = await new Promise(res => chrome.runtime.sendMessage({ action: 'GET_SETTINGS' }, res));
      if (r && r.settings) recording = r.settings.recording !== false;
    } catch {}
    for (const d of detectors) {
      try { d.start(); } catch (e) { /* swallow */ }
    }
  })();

  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (!msg || !msg.action) return;
    if (msg.action === 'APPLY_STATE') {
      if (Filtory.apply) {
        Filtory.apply.apply(msg.state).then(r => sendResponse(r));
      } else {
        sendResponse({ ok: false, error: 'apply engine missing' });
      }
      return true;
    }
    if (msg.action === 'GET_CURRENT') {
      sendResponse({ ok: true, state: getCurrent() });
      return false;
    }
    if (msg.action === 'SET_RECORDING') {
      recording = !!msg.value;
      sendResponse({ ok: true, recording });
      return false;
    }
  });
})();
