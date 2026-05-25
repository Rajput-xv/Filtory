try {
  importScripts(
    'utils/diff.js',
    'utils/telemetry.js',
    'core/filter-normalizer.js',
    'core/state-manager.js'
  );
} catch (e) {
  console.error('[Filtory] failed to load worker scripts', e);
}

const stateManager = self.Filtory && self.Filtory.stateManager;
const telemetry = self.Filtory && self.Filtory.telemetry;

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || !msg.action || !stateManager) return false;
  const tabId = sender.tab && sender.tab.id;
  const senderUrl = (sender.tab && sender.tab.url) || (msg.state && msg.state.url) || '';
  const fallbackDomain = stateManager.domainOf(senderUrl);

  switch (msg.action) {
    case 'FILTER_CHANGED': {
      const domain = fallbackDomain;
      if (!domain) { sendResponse({ ok: false, error: 'no domain' }); return false; }
      stateManager.pushState(domain, msg.state).then(({ history, pushed }) => {
        if (tabId) updateBadge(tabId, history.length);
        // Only fire Filter_Applied when the snapshot was actually new (passed
        // dedup). Avoids inflating event volume on identical re-pushes.
        if (pushed && telemetry) {
          telemetry.track('Filter_Applied', {
            domain,
            filter_count: Object.keys(msg.state.filters || {}).length,
            sources: msg.state.sources || []
          });
        }
        sendResponse({ ok: true, pushed, count: history.length });
      });
      return true;
    }

    case 'GET_HISTORY': {
      const domain = msg.domain || fallbackDomain;
      stateManager.getHistory(domain).then(history => sendResponse({ ok: true, history, domain }));
      return true;
    }

    case 'GET_PRESETS': {
      const domain = msg.domain || fallbackDomain;
      stateManager.getPresets(domain).then(presets => sendResponse({ ok: true, presets, domain }));
      return true;
    }

    case 'SAVE_PRESET': {
      const domain = msg.domain || fallbackDomain;
      stateManager.savePreset(domain, msg.name, msg.state)
        .then(presets => sendResponse({ ok: true, presets }));
      return true;
    }

    case 'DELETE_PRESET': {
      const domain = msg.domain || fallbackDomain;
      stateManager.deletePreset(domain, msg.id)
        .then(presets => sendResponse({ ok: true, presets }));
      return true;
    }

    case 'CLEAR_HISTORY': {
      const domain = msg.domain || fallbackDomain;
      stateManager.clearHistory(domain).then(() => {
        if (tabId) updateBadge(tabId, 0);
        sendResponse({ ok: true });
      });
      return true;
    }

    case 'APPLY_STATE': {
      const target = msg.tabId || tabId;
      if (!target) { sendResponse({ ok: false, error: 'no tab' }); return false; }
      chrome.tabs.sendMessage(target, { action: 'APPLY_STATE', state: msg.state }, r => {
        const err = chrome.runtime.lastError;
        sendResponse(err ? { ok: false, error: err.message } : (r || { ok: true }));
      });
      return true;
    }

    case 'GET_CURRENT_TAB_STATE': {
      const target = msg.tabId || tabId;
      if (!target) { sendResponse({ ok: false, error: 'no tab' }); return false; }
      chrome.tabs.sendMessage(target, { action: 'GET_CURRENT' }, r => {
        const err = chrome.runtime.lastError;
        sendResponse(err ? { ok: false, error: err.message } : (r || { ok: false }));
      });
      return true;
    }

    case 'GET_SETTINGS': {
      stateManager.getSettings().then(settings => sendResponse({ ok: true, settings }));
      return true;
    }

    case 'SET_SETTINGS': {
      stateManager.setSettings(msg.patch || {}).then(settings => {
        // Broadcast recording change to all tabs
        if ('recording' in (msg.patch || {})) {
          chrome.tabs.query({}, tabs => {
            for (const t of tabs) {
              try { chrome.tabs.sendMessage(t.id, { action: 'SET_RECORDING', value: settings.recording }, () => void chrome.runtime.lastError); } catch {}
            }
          });
        }
        sendResponse({ ok: true, settings });
      });
      return true;
    }

    case 'SET_RECORDING_FOR_TAB': {
      const target = msg.tabId || tabId;
      if (!target) { sendResponse({ ok: false }); return false; }
      chrome.tabs.sendMessage(target, { action: 'SET_RECORDING', value: !!msg.value }, r => {
        const err = chrome.runtime.lastError;
        sendResponse(err ? { ok: false, error: err.message } : (r || { ok: true }));
      });
      return true;
    }

    // ── Telemetry ─────────────────────────────────────────────────────
    case 'TRACK_EVENT': {
      if (!telemetry) { sendResponse({ ok: false, error: 'telemetry not loaded' }); return false; }
      telemetry.track(msg.event, msg.properties || {}).then(r => sendResponse(r));
      return true;
    }
    case 'GET_TELEMETRY_STATE': {
      if (!telemetry) { sendResponse({ ok: false }); return false; }
      Promise.all([telemetry.isEnabled(), telemetry.getUserId(), telemetry.allQuotaStatus()])
        .then(([enabled, userId, quotas]) => sendResponse({
          ok: true,
          enabled,
          userId,
          quotas,
          comingSoon: telemetry.COMING_SOON
        }));
      return true;
    }
    case 'SET_TELEMETRY_ENABLED': {
      if (!telemetry) { sendResponse({ ok: false }); return false; }
      telemetry.setEnabled(!!msg.value).then(v => {
        // Track the toggle itself (only fires if user just enabled it; off
        // returns early before sending). Useful to see opt-in rate.
        if (v) telemetry.track('Telemetry_Enabled', {});
        sendResponse({ ok: true, enabled: v });
      });
      return true;
    }
    case 'INC_QUOTA': {
      if (!telemetry) { sendResponse({ ok: false }); return false; }
      telemetry.incUsage(msg.feature).then(used => {
        const cap = telemetry.quotaCap(msg.feature);
        sendResponse({
          ok: true,
          used,
          cap: Number.isFinite(cap) ? cap : null,
          exceeded: Number.isFinite(cap) && used >= cap
        });
      });
      return true;
    }
    case 'GET_QUOTA': {
      if (!telemetry) { sendResponse({ ok: false }); return false; }
      telemetry.quotaStatus(msg.feature).then(s => sendResponse({ ok: true, ...s }));
      return true;
    }
  }
  return false;
});

function updateBadge(tabId, count) {
  try {
    chrome.action.setBadgeText({ tabId, text: count > 0 ? String(Math.min(99, count)) : '' });
    chrome.action.setBadgeBackgroundColor({ tabId, color: '#1a1a1a' });
  } catch {}
}

chrome.tabs.onUpdated.addListener((tabId, info, tab) => {
  if (info.status !== 'loading' || !tab || !tab.url) return;
  if (!stateManager) return;
  const domain = stateManager.domainOf(tab.url);
  if (!domain) { updateBadge(tabId, 0); return; }
  stateManager.getHistory(domain).then(h => updateBadge(tabId, h.length));
});

if (chrome.webNavigation && chrome.webNavigation.onHistoryStateUpdated) {
  chrome.webNavigation.onHistoryStateUpdated.addListener(details => {
    if (!stateManager) return;
    chrome.tabs.get(details.tabId, tab => {
      if (chrome.runtime.lastError || !tab) return;
      const domain = stateManager.domainOf(tab.url || '');
      if (!domain) return;
      stateManager.getHistory(domain).then(h => updateBadge(details.tabId, h.length));
    });
  });
}

chrome.runtime.onInstalled.addListener(details => {
  if (stateManager) stateManager.getSettings(); // ensures default seeded
  if (telemetry) {
    // Generate the anonymous userId on first install. This unblocks future
    // analytics — once the user opts in, every event will carry this ID.
    telemetry.ensureUserId().then(userId => {
      if (details.reason === 'install') {
        telemetry.track('Extension_Installed', { userId });
      }
    });
  }
});
