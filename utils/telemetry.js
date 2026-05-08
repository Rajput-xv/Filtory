(function () {
  const Filtory = (globalThis.Filtory = globalThis.Filtory || {});

  // ── Configure your PostHog project here ─────────────────────────────
  // Leave POSTHOG_KEY empty until you're ready to ship analytics. With an
  // empty key, track() short-circuits (no-op) so the rest of the extension
  // stays unaffected. Telemetry is also opt-in: track() returns early until
  // the user explicitly enables it in settings.
  const POSTHOG_KEY = 'phc_rxscaqsLUN2r9RQp8bJ8rryVSrHXafc9wsJZQudWwXNA';
  const POSTHOG_HOST = 'https://us.i.posthog.com';
  // ────────────────────────────────────────────────────────────────────

  const USER_ID_KEY = 'userId';
  const ENABLED_KEY = 'filtory:telemetry_enabled';
  const QUOTA_PREFIX = 'filtory:quota:';

  // Per-feature lifetime free-use caps. Pro is "Coming Soon" — exceeding the
  // cap shows an upsell but does NOT hard-block the action (soft paywall).
  // Use Infinity to leave a feature unlimited.
  const QUOTAS = {
    restore: 3,
    savePreset: 3,
    applyPreset: 3,
    exportJson: 1
  };

  // Features shipped as "Coming Soon" placeholders — clicks are tracked so we
  // can see which ones to build first, but they never run any logic.
  const COMING_SOON = [
    { id: 'crossDeviceSync', label: 'Cross-device sync', desc: 'Presets follow you across browsers' },
    { id: 'unlimitedPresets', label: 'Unlimited presets', desc: 'Remove the per-site preset cap' },
    { id: 'perSiteRules', label: 'Per-site filter rules', desc: 'Custom regex filter detection per domain' },
    { id: 'teamSharing', label: 'Team sharing', desc: 'Share presets with teammates via link' }
  ];

  function genId() {
    if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 14);
  }

  async function ensureUserId() {
    const r = await chrome.storage.local.get(USER_ID_KEY);
    if (r[USER_ID_KEY]) return r[USER_ID_KEY];
    const id = genId();
    await chrome.storage.local.set({ [USER_ID_KEY]: id });
    return id;
  }

  async function getUserId() {
    const r = await chrome.storage.local.get(USER_ID_KEY);
    return r[USER_ID_KEY] || '';
  }

  async function isEnabled() {
    const r = await chrome.storage.local.get(ENABLED_KEY);
    return r[ENABLED_KEY] === true;
  }

  async function setEnabled(value) {
    await chrome.storage.local.set({ [ENABLED_KEY]: !!value });
    return !!value;
  }

  async function track(event, properties) {
    if (!await isEnabled()) return { ok: false, reason: 'disabled' };
    if (!POSTHOG_KEY) return { ok: false, reason: 'no-key' };

    const distinct_id = await ensureUserId();
    const version = (chrome.runtime && chrome.runtime.getManifest)
      ? chrome.runtime.getManifest().version : 'unknown';

    const body = {
      api_key: POSTHOG_KEY,
      event,
      distinct_id,
      properties: {
        ...(properties || {}),
        $extension_version: version,
        $lib: 'filtory-extension'
      },
      timestamp: new Date().toISOString()
    };

    try {
      // keepalive lets the request survive after the service worker sleeps.
      // PostHog /capture/ supports CORS for browser/extension origins.
      await fetch(POSTHOG_HOST + '/capture/', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        keepalive: true
      });
      return { ok: true };
    } catch (e) {
      return { ok: false, error: String(e) };
    }
  }

  // ── Quota helpers ──────────────────────────────────────────────────
  function quotaCap(feature) {
    return Object.prototype.hasOwnProperty.call(QUOTAS, feature) ? QUOTAS[feature] : Infinity;
  }

  async function getUsage(feature) {
    const k = QUOTA_PREFIX + feature;
    const r = await chrome.storage.local.get(k);
    return r[k] || 0;
  }

  async function incUsage(feature) {
    const k = QUOTA_PREFIX + feature;
    const cur = (await chrome.storage.local.get(k))[k] || 0;
    const next = cur + 1;
    await chrome.storage.local.set({ [k]: next });
    return next;
  }

  async function quotaStatus(feature) {
    const used = await getUsage(feature);
    const cap = quotaCap(feature);
    return {
      feature,
      used,
      cap: Number.isFinite(cap) ? cap : null,
      remaining: Number.isFinite(cap) ? Math.max(0, cap - used) : null,
      exceeded: Number.isFinite(cap) && used >= cap
    };
  }

  async function allQuotaStatus() {
    const out = {};
    for (const f of Object.keys(QUOTAS)) out[f] = await quotaStatus(f);
    return out;
  }

  Filtory.telemetry = {
    POSTHOG_KEY, POSTHOG_HOST,
    QUOTAS, COMING_SOON,
    ensureUserId, getUserId,
    isEnabled, setEnabled,
    track,
    getUsage, incUsage, quotaStatus, allQuotaStatus, quotaCap
  };
})();
