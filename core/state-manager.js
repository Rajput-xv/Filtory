(function () {
  const Filtory = (globalThis.Filtory = globalThis.Filtory || {});

  const MAX_HISTORY = 20;
  const HISTORY_PREFIX = 'filtory:hist:';
  const PRESET_PREFIX = 'filtory:preset:';
  const SETTINGS_KEY = 'filtory:settings';

  const histKey = d => HISTORY_PREFIX + d;
  const presetKey = d => PRESET_PREFIX + d;

  function domainOf(url) {
    try { return new URL(url).hostname; } catch { return ''; }
  }

  // Per-key async lock. Concurrent FILTER_CHANGED messages would otherwise both
  // read the same top entry, both decide it's new, and both write — producing
  // duplicate history entries with identical filters.
  const _locks = new Map();
  async function _withLock(key, fn) {
    while (_locks.has(key)) {
      try { await _locks.get(key); } catch {}
    }
    const p = (async () => { try { return await fn(); } finally { _locks.delete(key); } })();
    _locks.set(key, p);
    return p;
  }

  async function getHistory(domain) {
    if (!domain) return [];
    const k = histKey(domain);
    const r = await chrome.storage.local.get(k);
    return r[k] || [];
  }

  // Compare two filter sets ignoring metadata. Returns true if they represent
  // the same filter selection (so the new state shouldn't be pushed).
  function filtersEqual(a, b) {
    if (!Filtory.diff) {
      // Fallback string compare
      try { return JSON.stringify(a) === JSON.stringify(b); } catch { return false; }
    }
    return Filtory.diff.isEmpty(Filtory.diff.diffFilters(a || {}, b || {}));
  }

  async function pushState(domain, state) {
    if (!domain || !state || !state.filters) return { pushed: false, history: [] };

    return _withLock('hist:' + domain, async () => {
      const history = await getHistory(domain);
      const top = history[0];

      // Drop if identical to top — only filter contents matter, not timestamps,
      // sources, or URL hash. Timestamps are metadata about *when* we captured,
      // not part of the filter selection.
      if (top && filtersEqual(top.filters, state.filters)) {
        return { pushed: false, history };
      }

      // Also: if the saved state has zero non-blocked filter keys, it carries no
      // useful information — skip rather than polluting history with empty rows.
      if (Object.keys(state.filters).length === 0) {
        return { pushed: false, history };
      }

      const entry = {
        id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
        filters: state.filters,
        sources: state.sources || [],
        timestamp: state.timestamp || Date.now(),
        url: state.url || ''
      };
      const next = [entry, ...history].slice(0, MAX_HISTORY);
      await chrome.storage.local.set({ [histKey(domain)]: next });
      return { pushed: true, history: next };
    });
  }

  async function clearHistory(domain) {
    if (!domain) return;
    await chrome.storage.local.remove(histKey(domain));
  }

  async function getPresets(domain) {
    if (!domain) return [];
    const k = presetKey(domain);
    const r = await chrome.storage.local.get(k);
    return r[k] || [];
  }

  async function savePreset(domain, name, state) {
    if (!domain || !name || !state) return [];
    const presets = await getPresets(domain);
    const entry = {
      id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      name,
      filters: state.filters || {},
      sources: state.sources || [],
      url: state.url || '',
      timestamp: Date.now()
    };
    const next = [entry, ...presets.filter(p => p.name !== name)];
    await chrome.storage.local.set({ [presetKey(domain)]: next });
    return next;
  }

  async function deletePreset(domain, id) {
    if (!domain || !id) return [];
    const presets = await getPresets(domain);
    const next = presets.filter(p => p.id !== id);
    await chrome.storage.local.set({ [presetKey(domain)]: next });
    return next;
  }

  async function getSettings() {
    const r = await chrome.storage.local.get(SETTINGS_KEY);
    return r[SETTINGS_KEY] || { recording: true };
  }

  async function setSettings(patch) {
    const cur = await getSettings();
    const next = { ...cur, ...patch };
    await chrome.storage.local.set({ [SETTINGS_KEY]: next });
    return next;
  }

  Filtory.stateManager = {
    domainOf,
    getHistory, pushState, clearHistory,
    getPresets, savePreset, deletePreset,
    getSettings, setSettings,
    MAX_HISTORY
  };
})();
