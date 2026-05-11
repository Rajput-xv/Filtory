# Filtory

A Chrome extension that remembers the filters you've applied on a site and lets you jump back to any previous combination with one click.

You've been there: you've narrowed down a shopping site to "wireless, in stock, under ₹2000, 4+ stars, Sony or JBL" — then accidentally clicked a category link and lost all of it. Filtory keeps a history of every filter state per domain so you can restore it instantly.

It works on most filter-driven sites without per-site rules: URL-param filtering (Amazon, Flipkart), SPA pushState filtering (ASOS, Myntra), and DOM-only filters that don't change the URL at all.

## How it works

Four detectors run side-by-side and feed into one merged state:

| Detector | What it watches |
|---|---|
| **URL** | `popstate`, `hashchange`, and page-world `history.pushState` / `replaceState` |
| **DOM** | `change` / `input` on form controls inside filter-like containers |
| **Mutation** | aria/data-state attribute flips on chip/pill/toggle UIs |
| **XHR** | Outgoing `fetch` / `XMLHttpRequest` request params |

Their outputs are merged on a 400 ms debounce. Each merged snapshot is compared against the last one — if nothing meaningful changed, it's discarded. Otherwise it goes into per-domain history (capped at 20 entries) in `chrome.storage.local`.

Two things keep history clean:

- **Key blocklist** — pagination, UTM, session, auth, cache-buster, and timestamp params are stripped before comparison, so reloading the same page doesn't churn out duplicates.
- **XHR-only key drop** — a key seen *only* in an XHR call (with no URL/DOM/Mutation backing) is dropped. XHR is the noisiest signal; it routinely picks up beacons and one-shot params that aren't real filters.

## Restoring

Each history entry stores the **URL at capture time**. Restoring is just `location.assign(savedUrl)` — same origin only. No filter reconstruction, no merging into the current URL state. If the saved entry doesn't have a URL (older entries, or pure client-side filter sites), it falls back to dispatching `change` events on form inputs that match the saved keys.

## Architecture

```
manifest.json
background.js              service worker — message router, dedup-locked state pushes, badge updates
content.js                 detector orchestrator — runs in every tab top-frame
core/
  filter-normalizer.js     merge detector partials, strip blocked keys, validate
  state-manager.js         chrome.storage history + presets, per-domain async lock
  apply-engine.js          restore strategies (URL-direct + DOM-replay fallback)
detectors/
  url-detector.js          popstate/hashchange + page-world history hook
  dom-detector.js          delegated change/input on filter-like inputs
  mutation-detector.js     MutationObserver on aria/data-state attrs
  xhr-detector.js          listens for messages from the page-world hook
  history-hook.page.js     PAGE WORLD — patches History.prototype to bridge pushState
  xhr-hook.page.js         PAGE WORLD — patches fetch + XMLHttpRequest
utils/
  diff.js                  added/removed/changed/same diff
  telemetry.js             anonymous userId + PostHog event sender + quota tracking
popup/
  popup.html / .css / .js  400×500 popup — History, Presets, diff view, Settings
```

The two `*.page.js` files run in the page's own JavaScript world because content scripts can't reliably patch host methods like `history.pushState` for the page itself — that's an isolated-world boundary. They dispatch normal DOM events to bridge back.

## Install (development)

1. `git clone` or copy this directory.
2. Open `chrome://extensions`.
3. Toggle **Developer mode** on (top right).
4. Click **Load unpacked** and select the project root.
5. Pin Filtory to the toolbar (puzzle icon → pin).

To pick up changes after editing: hit the reload icon on the Filtory card on `chrome://extensions`. Content scripts need a page reload too.

## Usage

- **Browse normally.** Apply filters on any site. Filtory records each meaningful change.
- **Click the toolbar icon.** History tab shows the last 20 snapshots for the current domain.
- **Click an entry.** The right panel shows what will change vs. your current page (added / removed / changed / same), plus the URL you'll be sent to.
- **Click Restore.** Filtory navigates to the saved URL. Same-origin only.
- **Presets.** Hit the save icon in the footer to bookmark the current filter combination with a name.
- **Recording toggle.** Top-right header — pauses capture without uninstalling.

## Settings

Open via the gear icon. Shows:

- Recording state, history count, preset count for the current site
- Free-tier usage counters (see below)
- "Coming Soon" features (cross-device sync, unlimited presets, per-site rules, team sharing)
- Privacy toggle for anonymous telemetry — **off by default**

## Telemetry

Filtory uses PostHog to count events like `Popup_Opened`, `Filter_Applied`, `Filter_Reverted`. It's opt-in: nothing is sent until you flip the Privacy toggle in Settings.

What gets sent: an anonymous random UUID per install, the event name, and aggregate properties (domain hostname, filter count, source types). Filter **keys and values** are never sent. Page content is never sent.

To use your own PostHog project, edit the key in [`utils/telemetry.js`](utils/telemetry.js):

```js
const POSTHOG_KEY = 'phc_your_key_here';
const POSTHOG_HOST = 'https://us.i.posthog.com';
```

Leave the key empty to disable network calls entirely.

## Free tier and "Pro (Coming Soon)"

Some actions have soft caps:

| Feature | Free uses |
|---|---|
| Restore from history | 3 |
| Save preset | 3 |
| Apply preset | 3 |
| Export history as JSON | 1 |

Hitting the cap shows a Pro upsell modal with a **Use anyway** button — the action still works, the modal is just there to gauge interest in a paid tier. Each gate-shown / bypassed / cancelled choice is tracked separately when telemetry is on, which signals which features to actually build for Pro.

The four "Coming Soon" tiles in Settings (cross-device sync, unlimited presets, per-site rules, team sharing) are placeholders — clicks fire `Pro_Feature_Clicked` and show a "Coming soon" toast.

## Privacy

- All filter history and presets live in `chrome.storage.local` on your machine. Nothing leaves the browser unless you opt in to telemetry.
- Telemetry payloads contain no filter contents, no URLs beyond hostname, no page text.
- The userId is a random UUID generated locally on install — never tied to a real account.

## Known limitations

- **DOM-replay restore** only works on sites whose form controls expose `name`, `id`, `data-filter`, `data-name`, or `aria-label` matching the saved keys. URL-pattern restore is the primary path and covers most sites.
- **Cross-origin restore** is refused. A saved URL on `example.com` won't be restored if you're on a different host.
- **iframes** are skipped — content script bails on non-top frames to avoid noise from ads and analytics. Remove the guard in [`content.js`](content.js) if a target site needs iframe capture.
- **Mutation detector** falls back to `"filter"` as a key when it can't find a nearby heading or aria-label. Multiple unrelated chip groups can collide under that key. Per-site rules (Pro, planned) would fix this.

## File reference

- [`manifest.json`](manifest.json) — MV3, `<all_urls>` host permission, content scripts run at `document_start`
- [`background.js`](background.js) — service worker; message router; install hook; badge updates
- [`content.js`](content.js) — boot orchestrator; runs in every tab top-frame
- [`core/filter-normalizer.js`](core/filter-normalizer.js) — `merge()`, `cleanFilters()`, `isBlocked()`
- [`core/state-manager.js`](core/state-manager.js) — `pushState()` with per-domain async lock, presets, settings
- [`core/apply-engine.js`](core/apply-engine.js) — `applyUrlDirect()` (primary) and DOM replay (fallback)
- [`detectors/url-detector.js`](detectors/url-detector.js) — URL param parsing; injects history hook
- [`detectors/dom-detector.js`](detectors/dom-detector.js) — delegated form-control listener
- [`detectors/mutation-detector.js`](detectors/mutation-detector.js) — aria/data attribute observer
- [`detectors/xhr-detector.js`](detectors/xhr-detector.js) — receives postMessages from page-world hook
- [`detectors/history-hook.page.js`](detectors/history-hook.page.js) — page-world `history.pushState` patch
- [`detectors/xhr-hook.page.js`](detectors/xhr-hook.page.js) — page-world fetch + XHR patches
- [`utils/diff.js`](utils/diff.js) — pure diff utility
- [`utils/telemetry.js`](utils/telemetry.js) — PostHog wrapper + usage quota tracking
- [`popup/popup.html`](popup/popup.html) / [`popup/popup.css`](popup/popup.css) / [`popup/popup.js`](popup/popup.js) — 400×500 popup UI with light/dark theme

## Stack

- Manifest V3
- Vanilla JS — no framework, no bundler, no build step
- `chrome.storage.local` for persistence
- PostHog for optional telemetry
- DM Sans / DM Mono for typography

## License

Not yet specified. Treat as source-available, all-rights-reserved until a LICENSE file is added.
