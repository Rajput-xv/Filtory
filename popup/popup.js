(function () {
  const $ = id => document.getElementById(id);

  const state = {
    tabId: null,
    tabUrl: '',
    domain: '',
    history: [],
    presets: [],
    current: { filters: {}, sources: [] },
    selectedTab: 'history',
    selectedHistoryId: null,
    selectedPresetId: null,
    recording: true,
    theme: 'light',
    telemetryEnabled: false,
    quotas: {},
    comingSoon: []
  };

  function send(msg) {
    return new Promise(resolve => {
      try {
        chrome.runtime.sendMessage(msg, r => {
          if (chrome.runtime.lastError) resolve({ ok: false, error: chrome.runtime.lastError.message });
          else resolve(r || { ok: false });
        });
      } catch (e) { resolve({ ok: false, error: String(e) }); }
    });
  }

  // Fire-and-forget telemetry. Background does the gating (opt-in + key check).
  function track(event, properties) {
    send({ action: 'TRACK_EVENT', event, properties });
  }
  async function consumeQuota(feature) {
    const r = await send({ action: 'INC_QUOTA', feature });
    // Refresh status so UI reflects new usage immediately
    state.quotas[feature] = await send({ action: 'GET_QUOTA', feature });
    return r;
  }

  // ── Diff (mirrors utils/diff.js) ──
  function diffFilters(prev, next) {
    prev = prev || {}; next = next || {};
    const added = {}, removed = {}, changed = {}, same = {};
    const keys = new Set([...Object.keys(prev), ...Object.keys(next)]);
    for (const k of keys) {
      const a = prev[k], b = next[k];
      const eq = stringEq(a, b);
      if (a === undefined && b !== undefined) added[k] = b;
      else if (a !== undefined && b === undefined) removed[k] = a;
      else if (!eq) changed[k] = { from: a, to: b };
      else same[k] = a;
    }
    return { added, removed, changed, same };
  }

  function stringEq(a, b) {
    if (a === b) return true;
    if (Array.isArray(a) && Array.isArray(b)) {
      if (a.length !== b.length) return false;
      const sa = [...a].map(String).sort(), sb = [...b].map(String).sort();
      return sa.every((v, i) => v === sb[i]);
    }
    return String(a) === String(b);
  }

  // ── Time formatting ──
  function relTime(ts) {
    const s = Math.floor((Date.now() - ts) / 1000);
    if (s < 5) return 'just now';
    if (s < 60) return s + 's ago';
    if (s < 3600) return Math.floor(s / 60) + ' min ago';
    if (s < 86400) return Math.floor(s / 3600) + ' hr ago';
    return Math.floor(s / 86400) + ' day ago';
  }

  function sourceBadge(sources) {
    if (!sources || !sources.length) return 'unknown';
    if (sources.includes('url')) return 'URL params';
    if (sources.includes('dom')) return 'Form input';
    if (sources.includes('mutation')) return 'DOM state';
    if (sources.includes('xhr')) return 'XHR call';
    return sources[0];
  }

  function valDisplay(v) {
    if (Array.isArray(v)) return v.join(', ');
    return String(v);
  }

  // ── Theme ──
  function applyTheme(theme) {
    document.documentElement.dataset.theme = theme;
    state.theme = theme;
    const icon = $('themeIcon');
    if (theme === 'dark') {
      icon.innerHTML = '<path d="M13 9.5A5.5 5.5 0 0 1 6.5 3a5.5 5.5 0 1 0 6.5 6.5z"/>';
    } else {
      icon.innerHTML = '<circle cx="8" cy="8" r="3"/><path d="M8 1v2M8 13v2M1 8h2M13 8h2M3.5 3.5l1.4 1.4M11.1 11.1l1.4 1.4M3.5 12.5l1.4-1.4M11.1 4.9l1.4-1.4"/>';
    }
    try { localStorage.setItem('filtory.theme', theme); } catch {}
  }

  function loadTheme() {
    let t = 'light';
    try { t = localStorage.getItem('filtory.theme') || 'light'; } catch {}
    applyTheme(t);
  }

  // ── Render: history list ──
  function renderHistory() {
    const list = $('historyList');
    $('leftHeader').textContent = 'History';

    if (!state.history.length) {
      list.innerHTML = `<div class="hist-empty">No filter changes captured yet on this site.</div>`;
      return;
    }
    list.innerHTML = state.history.map(h => `
      <div class="hist-item${state.selectedHistoryId === h.id ? ' active' : ''}" data-id="${h.id}" data-kind="history">
        <div class="hist-time">${relTime(h.timestamp)}</div>
        <div class="hist-meta">${Object.keys(h.filters).length} filter${Object.keys(h.filters).length === 1 ? '' : 's'}</div>
        <div class="hist-badge">${sourceBadge(h.sources)}</div>
      </div>
    `).join('');
  }

  function renderPresets() {
    const list = $('historyList');
    $('leftHeader').textContent = 'Presets';
    if (!state.presets.length) {
      list.innerHTML = `<div class="hist-empty">No saved presets.<br>Click the save icon below to save the current filters.</div>`;
      return;
    }
    list.innerHTML = state.presets.map(p => `
      <div class="hist-item${state.selectedPresetId === p.id ? ' active' : ''}" data-id="${p.id}" data-kind="preset">
        <div class="preset-row">
          <div class="preset-name">${escapeHtml(p.name)}</div>
          <button class="preset-del" data-del="${p.id}" title="Delete preset" aria-label="Delete preset">×</button>
        </div>
        <div class="hist-meta">${Object.keys(p.filters).length} filter${Object.keys(p.filters).length === 1 ? '' : 's'}</div>
        <div class="hist-badge">${relTime(p.timestamp)}</div>
      </div>
    `).join('');
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, c => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    })[c]);
  }

  // Stable, case-insensitive alphabetical sort by key
  function sortByKey(entries) {
    return entries.slice().sort((a, b) => {
      const ka = String(a[0]).toLowerCase();
      const kb = String(b[0]).toLowerCase();
      if (ka < kb) return -1;
      if (ka > kb) return 1;
      return 0;
    });
  }
  function sortKeys(keys) {
    return keys.slice().sort((a, b) => {
      const ka = String(a).toLowerCase();
      const kb = String(b).toLowerCase();
      if (ka < kb) return -1;
      if (ka > kb) return 1;
      return 0;
    });
  }

  // ── Render: right panel (current or diff) ──
  function getSelectedFilters() {
    if (state.selectedTab === 'history' && state.selectedHistoryId) {
      const h = state.history.find(x => x.id === state.selectedHistoryId);
      return h ? h.filters : null;
    }
    if (state.selectedTab === 'presets' && state.selectedPresetId) {
      const p = state.presets.find(x => x.id === state.selectedPresetId);
      return p ? p.filters : null;
    }
    return null;
  }

  function renderRight() {
    const panel = $('rightPanel');
    const selected = getSelectedFilters();
    const current = state.current.filters || {};

    if (!selected) {
      // Show current filters
      const keys = sortKeys(Object.keys(current));
      if (!keys.length) {
        panel.innerHTML = `
          <div class="panel-header">Current filters</div>
          <div class="empty-state">
            <svg viewBox="0 0 32 32" fill="none" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M5 8h22M9 16h14M13 24h6"/></svg>
            <div class="em-title">No filters detected yet</div>
            <div>Apply any filter on this page and Filtory will track it.</div>
          </div>`;
        return;
      }
      panel.innerHTML = `
        <div class="panel-header">Current filters · ${state.current.sources && state.current.sources.length ? state.current.sources.join(', ') : 'live'}</div>
        <div class="filter-list">
          ${keys.map(k => `
            <div class="filter-row">
              <span class="filter-key">${escapeHtml(k)}</span>
              <span class="filter-val">${escapeHtml(valDisplay(current[k]))}</span>
            </div>
          `).join('')}
        </div>`;
      return;
    }

    const diff = diffFilters(selected, current);
    const ch = Object.keys(diff.changed).length;
    const ad = Object.keys(diff.added).length;
    const rm = Object.keys(diff.removed).length;
    const noChange = ch + ad + rm === 0;

    const kind = state.selectedTab === 'history'
      ? (state.history.find(x => x.id === state.selectedHistoryId) || {})
      : (state.presets.find(x => x.id === state.selectedPresetId) || {});
    const headerLabel = state.selectedTab === 'history'
      ? `Restoring · ${relTime(kind.timestamp || Date.now())}`
      : `Restoring preset · ${escapeHtml(kind.name || '')}`;

    const rows = [];
    // Group order: changed, added, removed, then same. Within each group,
    // sort alphabetically (case-insensitive) by filter key.
    for (const [k, val] of sortByKey(Object.entries(diff.changed))) {
      rows.push(`<div class="filter-row">
        <span class="filter-key">${escapeHtml(k)}</span>
        <div class="arrow-val">
          <span class="filter-val changed">${escapeHtml(valDisplay(val.from))}</span>
          <span class="arrow-sep">←</span>
          <span class="arrow-strike">${escapeHtml(valDisplay(val.to))}</span>
        </div>
        <span class="diff-tag tag-changed">change</span>
      </div>`);
    }
    for (const [k, v] of sortByKey(Object.entries(diff.added))) {
      rows.push(`<div class="filter-row">
        <span class="filter-key">${escapeHtml(k)}</span>
        <span class="filter-val added">${escapeHtml(valDisplay(v))}</span>
        <span class="diff-tag tag-added">restore</span>
      </div>`);
    }
    for (const [k, v] of sortByKey(Object.entries(diff.removed))) {
      rows.push(`<div class="filter-row">
        <span class="filter-key">${escapeHtml(k)}</span>
        <span class="filter-val removed">${escapeHtml(valDisplay(v))}</span>
        <span class="diff-tag tag-removed">remove</span>
      </div>`);
    }
    for (const [k, v] of sortByKey(Object.entries(diff.same))) {
      rows.push(`<div class="filter-row">
        <span class="filter-key">${escapeHtml(k)}</span>
        <span class="filter-val diff-unchanged">${escapeHtml(valDisplay(v))}</span>
        <span class="diff-tag tag-same">same</span>
      </div>`);
    }

    const urlPattern = kind.url
      ? `<div class="url-pattern" title="${escapeHtml(kind.url)}">↪ ${escapeHtml(prettifyUrl(kind.url))}</div>`
      : `<div class="url-pattern url-pattern-empty">No URL pattern saved — will rebuild from filters</div>`;

    panel.innerHTML = `
      <div class="panel-header">${headerLabel}</div>
      ${urlPattern}
      ${noChange
        ? `<div class="diff-summary" style="color:var(--diff-added)">No changes — identical to current</div>`
        : `<div class="diff-summary">
            ${ch ? `<span class="ds-item"><span class="ds-dot changed"></span>${ch} changed</span>` : ''}
            ${ad ? `<span class="ds-item"><span class="ds-dot added"></span>${ad} restored</span>` : ''}
            ${rm ? `<span class="ds-item"><span class="ds-dot removed"></span>${rm} removed</span>` : ''}
          </div>`}
      <div class="filter-list">${rows.join('')}</div>
    `;
  }

  // Strip protocol/host so the URL pattern reads compactly (path + query only).
  function prettifyUrl(href) {
    try {
      const u = new URL(href);
      return (u.pathname || '/') + (u.search || '') + (u.hash || '');
    } catch {
      return href;
    }
  }

  function renderRestoreButton() {
    const btn = $('restoreBtn');
    const label = $('restoreLabel');
    btn.classList.remove('success');

    if (state.selectedTab === 'history' && state.selectedHistoryId) {
      const h = state.history.find(x => x.id === state.selectedHistoryId);
      btn.disabled = false;
      label.textContent = h ? `Restore ${relTime(h.timestamp)}` : 'Restore';
      return;
    }
    if (state.selectedTab === 'presets' && state.selectedPresetId) {
      const p = state.presets.find(x => x.id === state.selectedPresetId);
      btn.disabled = false;
      label.textContent = p ? `Apply preset “${p.name}”` : 'Apply';
      return;
    }
    btn.disabled = true;
    label.textContent = state.selectedTab === 'presets' ? 'Select a preset to apply' : 'Select a state to restore';
  }

  function renderAll() {
    if (state.selectedTab === 'history') renderHistory();
    else renderPresets();
    renderRight();
    renderRestoreButton();
  }

  // ── Data loaders ──
  async function loadHistory() {
    if (!state.domain) return;
    const r = await send({ action: 'GET_HISTORY', domain: state.domain });
    state.history = (r && r.history) || [];
  }

  async function loadPresets() {
    if (!state.domain) return;
    const r = await send({ action: 'GET_PRESETS', domain: state.domain });
    state.presets = (r && r.presets) || [];
  }

  async function loadCurrent() {
    if (!state.tabId) return;
    const r = await send({ action: 'GET_CURRENT_TAB_STATE', tabId: state.tabId });
    if (r && r.ok && r.state) state.current = r.state;
  }

  async function loadSettings() {
    const r = await send({ action: 'GET_SETTINGS' });
    if (r && r.ok && r.settings) state.recording = r.settings.recording !== false;
    paintRecording();
  }

  async function loadTelemetry() {
    const r = await send({ action: 'GET_TELEMETRY_STATE' });
    if (r && r.ok) {
      state.telemetryEnabled = !!r.enabled;
      state.quotas = r.quotas || {};
      state.comingSoon = r.comingSoon || [];
    }
  }

  function paintRecording() {
    const t = $('mainToggle');
    const lbl = $('toggleLabel');
    t.classList.toggle('off', !state.recording);
    t.setAttribute('aria-checked', state.recording ? 'true' : 'false');
    if (state.recording) {
      lbl.classList.remove('paused');
      lbl.innerHTML = '<span class="rec-dot"></span>Recording';
    } else {
      lbl.classList.add('paused');
      lbl.innerHTML = '<span class="rec-dot"></span>Paused';
    }
  }

  // ── Actions ──
  async function doRestore() {
    const filters = getSelectedFilters();
    if (!filters || !state.tabId) return;
    const sourceState = state.selectedTab === 'history'
      ? state.history.find(x => x.id === state.selectedHistoryId)
      : state.presets.find(x => x.id === state.selectedPresetId);

    // Soft paywall: warn once after free uses are spent. The action still
    // proceeds — we just surface the upsell and track demand for Pro.
    const feature = state.selectedTab === 'history' ? 'restore' : 'applyPreset';
    const q = state.quotas[feature];
    if (q && q.exceeded) {
      const cont = await proGate(feature, q);
      if (!cont) return;
    }

    const stateToApply = {
      filters,
      sources: (sourceState && sourceState.sources) || ['url'],
      url: (sourceState && sourceState.url) || ''
    };

    const btn = $('restoreBtn');
    const label = $('restoreLabel');
    btn.disabled = true;
    label.textContent = 'Restoring…';

    const r = await send({ action: 'APPLY_STATE', tabId: state.tabId, state: stateToApply });

    if (r && r.ok !== false) {
      btn.classList.add('success');
      label.textContent = '✓ Filters restored';
      toast('Filters restored');
      consumeQuota(feature);
      track('Filter_Reverted', {
        domain: state.domain,
        kind: state.selectedTab,
        filter_count: Object.keys(filters).length,
        had_url_pattern: !!stateToApply.url,
        post_quota: q ? q.exceeded : false
      });
      setTimeout(() => window.close(), 700);
    } else {
      btn.disabled = false;
      label.textContent = 'Could not apply';
      toast((r && r.error) || 'Apply failed');
      setTimeout(renderRestoreButton, 1500);
    }
  }

  async function doSavePreset() {
    if (!state.domain) { toast('No site detected'); return; }
    if (!Object.keys(state.current.filters).length) {
      toast('No filters to save');
      return;
    }
    const q = state.quotas.savePreset;
    if (q && q.exceeded) {
      const cont = await proGate('savePreset', q);
      if (!cont) return;
    }
    const name = await prompt('Save current filters', 'Preset name', '');
    if (!name) return;
    const r = await send({
      action: 'SAVE_PRESET',
      domain: state.domain,
      name,
      state: state.current
    });
    if (r && r.ok) {
      state.presets = r.presets;
      switchTab('presets');
      toast('Preset saved');
      consumeQuota('savePreset');
      track('Preset_Saved', {
        domain: state.domain,
        filter_count: Object.keys(state.current.filters).length
      });
    } else {
      toast('Save failed');
    }
  }

  async function doDeletePreset(id) {
    const ok = await confirmDialog('Delete preset?', 'This cannot be undone.');
    if (!ok) return;
    const r = await send({ action: 'DELETE_PRESET', domain: state.domain, id });
    if (r && r.ok) {
      state.presets = r.presets;
      if (state.selectedPresetId === id) state.selectedPresetId = null;
      renderAll();
      toast('Preset deleted');
    }
  }

  async function doToggleRecording() {
    state.recording = !state.recording;
    paintRecording();
    await send({ action: 'SET_SETTINGS', patch: { recording: state.recording } });
    if (state.tabId) {
      await send({ action: 'SET_RECORDING_FOR_TAB', tabId: state.tabId, value: state.recording });
    }
  }

  async function doClearHistory() {
    const ok = await confirmDialog('Clear history?', `Removes all ${state.history.length} filter snapshots for ${state.domain}. Presets stay.`);
    if (!ok) return;
    await send({ action: 'CLEAR_HISTORY', domain: state.domain });
    state.history = [];
    state.selectedHistoryId = null;
    renderAll();
    toast('History cleared');
  }

  // ── Modals ──
  function prompt(title, label, defaultVal) {
    return new Promise(resolve => {
      $('modalTitle').textContent = title;
      $('modalBody').innerHTML = `<div>${escapeHtml(label)}</div><input type="text" id="modalInput" placeholder="${escapeHtml(label)}" value="${escapeHtml(defaultVal || '')}">`;
      $('modal').hidden = false;
      const input = $('modalInput');
      input.focus(); input.select();
      const cleanup = () => {
        $('modal').hidden = true;
        $('modalConfirm').onclick = null;
        $('modalCancel').onclick = null;
        input.onkeydown = null;
      };
      $('modalConfirm').onclick = () => { const v = input.value.trim(); cleanup(); resolve(v || null); };
      $('modalCancel').onclick = () => { cleanup(); resolve(null); };
      input.onkeydown = e => {
        if (e.key === 'Enter') { const v = input.value.trim(); cleanup(); resolve(v || null); }
        if (e.key === 'Escape') { cleanup(); resolve(null); }
      };
    });
  }

  function confirmDialog(title, body) {
    return new Promise(resolve => {
      $('modalTitle').textContent = title;
      $('modalBody').innerHTML = `<div>${escapeHtml(body)}</div>`;
      $('modal').hidden = false;
      const cleanup = () => { $('modal').hidden = true; $('modalConfirm').onclick = null; $('modalCancel').onclick = null; };
      $('modalConfirm').onclick = () => { cleanup(); resolve(true); };
      $('modalCancel').onclick = () => { cleanup(); resolve(false); };
    });
  }

  function quotaLine(feature, label) {
    const q = state.quotas[feature];
    if (!q) return '';
    const cap = q.cap == null ? '∞' : q.cap;
    const stateClass = q.exceeded ? 'pro-locked' : (q.remaining === 0 ? 'pro-locked' : '');
    return `<div class="settings-row ${stateClass}">
      <span>${escapeHtml(label)}</span>
      <span class="usage-tag">${q.used} / ${cap}${q.exceeded ? ' · Pro' : ''}</span>
    </div>`;
  }

  function settingsDialog() {
    track('Advanced_Settings_Toggled', { domain: state.domain });

    const cs = (state.comingSoon || []).map(item => `
      <div class="settings-row pro-locked" data-coming="${escapeHtml(item.id)}">
        <div>
          <div>${escapeHtml(item.label)}</div>
          <div class="cs-desc">${escapeHtml(item.desc)}</div>
        </div>
        <span class="pro-badge">Coming Soon</span>
      </div>
    `).join('');

    $('modalTitle').textContent = 'Filtory · Settings';
    $('modalBody').innerHTML = `
      <div class="settings-section">
        <div class="settings-section-title">This site</div>
        <div class="settings-row">
          <span>Recording</span>
          <span class="usage-tag ${state.recording ? '' : 'paused'}">${state.recording ? 'On' : 'Paused'}</span>
        </div>
        <div class="settings-row">
          <span>History snapshots</span>
          <span class="usage-tag">${state.history.length}</span>
        </div>
        <div class="settings-row">
          <span>Presets</span>
          <span class="usage-tag">${state.presets.length}</span>
        </div>
        <div class="settings-row">
          <span class="danger">Clear history for this site</span>
          <button class="btn-ghost" id="clearHistBtn" style="color:var(--diff-removed)">Clear</button>
        </div>
      </div>

      <div class="settings-section">
        <div class="settings-section-title">Free tier usage <span class="settings-section-hint">soft caps · Pro coming soon</span></div>
        ${quotaLine('restore', 'Restore from history')}
        ${quotaLine('savePreset', 'Save preset')}
        ${quotaLine('applyPreset', 'Apply preset')}
        <div class="settings-row" id="exportRow">
          <span>Export history as JSON</span>
          <button class="btn-ghost" id="exportBtn">${(state.quotas.exportJson && state.quotas.exportJson.exceeded) ? 'Pro' : 'Export'}</button>
        </div>
      </div>

      <div class="settings-section">
        <div class="settings-section-title">Coming Soon</div>
        ${cs}
      </div>

      <div class="settings-section">
        <div class="settings-section-title">Privacy</div>
        <div class="settings-row">
          <div>
            <div>Anonymous usage analytics</div>
            <div class="cs-desc">Helps us prioritise features. No PII, no filter values — just event counts.</div>
          </div>
          <div class="toggle ${state.telemetryEnabled ? '' : 'off'}" id="telemetryToggle" role="switch" aria-checked="${state.telemetryEnabled}"></div>
        </div>
      </div>
    `;

    $('modal').hidden = false;
    $('modalConfirm').textContent = 'Done';
    $('modalCancel').style.display = 'none';
    const close = () => {
      $('modal').hidden = true;
      $('modalConfirm').onclick = null;
      $('modalConfirm').textContent = 'OK';
      $('modalCancel').style.display = '';
    };
    $('modalConfirm').onclick = close;

    const clearBtn = $('clearHistBtn');
    if (clearBtn) clearBtn.onclick = () => { close(); doClearHistory(); };

    const exportBtn = $('exportBtn');
    if (exportBtn) exportBtn.onclick = () => doExportHistory(close);

    // Coming-soon items are just trackers — no implementation behind them yet.
    document.querySelectorAll('[data-coming]').forEach(row => {
      row.onclick = () => {
        track('Pro_Feature_Clicked', { feature: row.dataset.coming, status: 'coming_soon' });
        toast('Coming soon — we’ll let you know.');
      };
    });

    const tog = $('telemetryToggle');
    if (tog) tog.onclick = async () => {
      state.telemetryEnabled = !state.telemetryEnabled;
      tog.classList.toggle('off', !state.telemetryEnabled);
      tog.setAttribute('aria-checked', state.telemetryEnabled ? 'true' : 'false');
      await send({ action: 'SET_TELEMETRY_ENABLED', value: state.telemetryEnabled });
    };
  }

  async function doExportHistory(closeDialog) {
    const q = state.quotas.exportJson;
    if (q && q.exceeded) {
      const cont = await proGate('exportJson', q);
      if (!cont) return;
    }
    const payload = {
      domain: state.domain,
      exportedAt: new Date().toISOString(),
      history: state.history,
      presets: state.presets
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `filtory-${state.domain || 'export'}-${Date.now()}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    consumeQuota('exportJson');
    track('Export_JSON', { domain: state.domain, items: state.history.length + state.presets.length });
    toast('Exported');
    if (closeDialog) closeDialog();
  }

  // Pro upsell modal. Returns true if user clicked "Use anyway" (action proceeds),
  // false if cancelled. Either choice is tracked — both are signal.
  function proGate(feature, q) {
    return new Promise(resolve => {
      track('Pro_Gate_Shown', { feature, used: q && q.used, cap: q && q.cap });
      $('modalTitle').textContent = 'Pro feature · Coming Soon';
      $('modalBody').innerHTML = `
        <div>You've used <strong>${q ? q.used : '?'}</strong> of <strong>${q && q.cap != null ? q.cap : '?'}</strong> free <em>${escapeHtml(feature)}</em> actions.</div>
        <div class="cs-desc" style="margin-top:8px">Pro is on the way. For now you can keep using this — your support helps us prioritise what to ship next.</div>
      `;
      $('modal').hidden = false;
      $('modalConfirm').textContent = 'Use anyway';
      $('modalCancel').textContent = 'Cancel';
      $('modalCancel').style.display = '';
      const cleanup = () => {
        $('modal').hidden = true;
        $('modalConfirm').onclick = null;
        $('modalCancel').onclick = null;
        $('modalConfirm').textContent = 'OK';
        $('modalCancel').textContent = 'Cancel';
      };
      $('modalConfirm').onclick = () => {
        track('Pro_Gate_Bypassed', { feature });
        cleanup(); resolve(true);
      };
      $('modalCancel').onclick = () => {
        track('Pro_Gate_Cancelled', { feature });
        cleanup(); resolve(false);
      };
    });
  }

  // ── Toast ──
  let toastTimer = null;
  function toast(msg) {
    const t = $('toast');
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.hidden = true; }, 1800);
  }

  // ── Tabs ──
  function switchTab(name) {
    state.selectedTab = name;
    document.querySelectorAll('.tab').forEach(t => t.classList.toggle('active', t.dataset.tab === name));
    renderAll();
  }

  // ── Selection handling ──
  function onListClick(e) {
    const del = e.target.closest('[data-del]');
    if (del) {
      e.stopPropagation();
      doDeletePreset(del.dataset.del);
      return;
    }
    const item = e.target.closest('.hist-item');
    if (!item) return;
    const id = item.dataset.id;
    const kind = item.dataset.kind;
    if (kind === 'history') {
      state.selectedHistoryId = state.selectedHistoryId === id ? null : id;
    } else {
      state.selectedPresetId = state.selectedPresetId === id ? null : id;
    }
    renderAll();
  }

  // ── Boot ──
  async function init() {
    loadTheme();

    const tabs = await new Promise(res => chrome.tabs.query({ active: true, currentWindow: true }, res));
    const tab = tabs && tabs[0];
    if (tab) {
      state.tabId = tab.id;
      state.tabUrl = tab.url || '';
      try { state.domain = new URL(state.tabUrl).hostname; } catch { state.domain = ''; }
    }
    $('brandDomain').textContent = state.domain || 'no site detected';

    await Promise.all([loadHistory(), loadPresets(), loadCurrent(), loadSettings(), loadTelemetry()]);
    renderAll();

    track('Popup_Opened', {
      domain: state.domain,
      history_count: state.history.length,
      preset_count: state.presets.length,
      has_current_filters: Object.keys(state.current.filters || {}).length > 0
    });

    // Wire events
    $('themeBtn').addEventListener('click', () => applyTheme(state.theme === 'light' ? 'dark' : 'light'));
    $('mainToggle').addEventListener('click', doToggleRecording);
    $('mainToggle').addEventListener('keydown', e => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); doToggleRecording(); } });
    $('tabHistory').addEventListener('click', () => switchTab('history'));
    $('tabPresets').addEventListener('click', () => switchTab('presets'));
    $('historyList').addEventListener('click', onListClick);
    $('restoreBtn').addEventListener('click', doRestore);
    $('savePresetBtn').addEventListener('click', doSavePreset);
    $('settingsBtn').addEventListener('click', settingsDialog);
    $('modal').addEventListener('click', e => { if (e.target.id === 'modal') $('modal').hidden = true; });
  }

  init();
})();
