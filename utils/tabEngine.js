/**
 * TabPulse — shared core engine.
 *
 * Pure ES module, zero dependencies. Every function runs on demand in the
 * extension page that needs it; nothing is cached and no background worker
 * exists.
 *
 * Chrome does not expose per-tab OS memory to extensions, so memory figures
 * here are deliberately labeled *estimates*. They combine a domain weight
 * heuristic with live tab state (frozen, audible, focused, idle) to produce a
 * useful Activity & Memory Impact Score.
 *
 * Data flow for grouping is a single O(n) pass over one chrome.tabs.query()
 * result, bucketed with Map/Set, followed by one batched group call per domain
 * and one batched title/color update per group.
 */

export const TAB_GROUP_ID_NONE = -1;

export const GROUP_COLORS = Object.freeze([
  'blue',
  'cyan',
  'green',
  'yellow',
  'orange',
  'pink',
  'purple',
  'red',
]);

export const DASHBOARD_PATH = 'dashboard/dashboard.html';

const WEB_PROTOCOLS = new Set(['http:', 'https:', 'file:']);
const INTERNAL_PROTOCOLS = new Set([
  'chrome:',
  'chrome-extension:',
  'chrome-untrusted:',
  'edge:',
  'about:',
  'devtools:',
  'view-source:',
  'data:',
  'blob:',
  'javascript:',
  'ftp:',
]);

const nowMs = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

/* ------------------------------------------------------------------ */
/* Domain helpers                                                      */
/* ------------------------------------------------------------------ */

/** Fast protocol read without constructing a URL object. */
function protocolOf(url) {
  if (typeof url !== 'string') return '';
  const i = url.indexOf(':');
  return i > 0 ? url.slice(0, i + 1).toLowerCase() : '';
}

/**
 * Extract a display/grouping key from any URL. Never throws.
 * - https://www.GitHub.com/x -> github.com
 * - chrome://extensions       -> chrome://extensions
 * - file:///C:/notes.txt      -> file://local
 */
export function extractDomain(rawUrl) {
  if (typeof rawUrl !== 'string' || rawUrl.length === 0) return 'unknown';
  const protocol = protocolOf(rawUrl);
  if (protocol === 'about:') {
    const rest = rawUrl.slice(6).replace(/[/?#].*$/, '') || 'blank';
    return `about:${rest}`.toLowerCase();
  }
  if (protocol === 'chrome-extension:') return 'extension page';
  if (protocol === 'file:') return 'file://local';
  if (!WEB_PROTOCOLS.has(protocol) && protocol !== '') {
    try {
      const url = new URL(rawUrl);
      const host = url.hostname || url.pathname.replace(/^\/+/, '').split('/')[0] || 'page';
      return `${protocol}//${host}`.toLowerCase();
    } catch {
      return protocol.replace(':', '') + ' page';
    }
  }
  try {
    const url = new URL(rawUrl);
    const host = (url.hostname || '').toLowerCase().replace(/\.$/, '');
    if (!host) return protocol === 'file:' ? 'file://local' : 'local page';
    return host.startsWith('www.') ? host.slice(4) : host;
  } catch {
    return 'unknown';
  }
}

/** FNV-1a, 32-bit. Stable across sessions and machines. */
function hashString(input) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/** Deterministic Chrome tab-group color for a domain. */
export function colorForDomain(domain) {
  return GROUP_COLORS[hashString(String(domain)) % GROUP_COLORS.length];
}

/* ------------------------------------------------------------------ */
/* Memory heuristic                                                    */
/* ------------------------------------------------------------------ */

// Most specific hosts first. Values are rough awake-tab footprints in MB.
const HOST_WEIGHTS = [
  ['earth.google.com', 300],
  ['meet.google.com', 245],
  ['mail.google.com', 225],
  ['docs.google.com', 205],
  ['drive.google.com', 185],
  ['sheets.google.com', 185],
  ['slides.google.com', 185],
  ['calendar.google.com', 150],
  ['maps.google.com', 190],
  ['translate.google.com', 85],
  ['music.youtube.com', 260],
  ['youtube.com', 315],
  ['youtu.be', 200],
  ['figma.com', 305],
  ['canva.com', 220],
  ['miro.com', 185],
  ['notion.so', 170],
  ['notion.site', 170],
  ['slack.com', 245],
  ['discord.com', 220],
  ['teams.microsoft.com', 255],
  ['zoom.us', 250],
  ['web.telegram.org', 150],
  ['web.whatsapp.com', 160],
  ['chatgpt.com', 205],
  ['chat.openai.com', 205],
  ['claude.ai', 200],
  ['gemini.google.com', 200],
  ['perplexity.ai', 150],
  ['netflix.com', 265],
  ['twitch.tv', 295],
  ['hulu.com', 240],
  ['disneyplus.com', 250],
  ['primevideo.com', 240],
  ['spotify.com', 185],
  ['music.apple.com', 170],
  ['tv.apple.com', 230],
  ['soundcloud.com', 140],
  ['github.com', 130],
  ['github.io', 80],
  ['gitlab.com', 125],
  ['bitbucket.org', 120],
  ['stackoverflow.com', 85],
  ['stackexchange.com', 80],
  ['developer.mozilla.org', 80],
  ['npmjs.com', 90],
  ['vercel.com', 110],
  ['vercel.app', 100],
  ['netlify.app', 100],
  ['pages.dev', 80],
  ['cloudflare.com', 110],
  ['aws.amazon.com', 170],
  ['console.cloud.google.com', 180],
  ['portal.azure.com', 190],
  ['reddit.com', 110],
  ['news.ycombinator.com', 55],
  ['x.com', 140],
  ['twitter.com', 140],
  ['instagram.com', 155],
  ['facebook.com', 150],
  ['linkedin.com', 120],
  ['tiktok.com', 170],
  ['pinterest.com', 130],
  ['tumblr.com', 120],
  ['amazon.com', 115],
  ['ebay.com', 100],
  ['etsy.com', 105],
  ['walmart.com', 110],
  ['shopify.com', 130],
  ['airtable.com', 165],
  ['trello.com', 140],
  ['asana.com', 150],
  ['atlassian.net', 160],
  ['salesforce.com', 200],
  ['office.com', 185],
  ['outlook.office.com', 175],
  ['outlook.live.com', 170],
  ['microsoft365.com', 185],
  ['dropbox.com', 165],
  ['box.com', 155],
  ['onedrive.live.com', 160],
  ['icloud.com', 160],
  ['proton.me', 140],
  ['mail.yahoo.com', 150],
  ['1password.com', 90],
  ['lastpass.com', 95],
  ['bitwarden.com', 85],
  ['wikipedia.org', 55],
  ['wikimedia.org', 55],
  ['medium.com', 70],
  ['substack.com', 65],
  ['dev.to', 75],
  ['stackblitz.com', 190],
  ['codepen.io', 150],
  ['codesandbox.io', 190],
  ['replit.com', 180],
  ['jsfiddle.net', 110],
  ['weather.com', 75],
  ['accuweather.com', 75],
  ['google.com', 90],
  ['bing.com', 95],
  ['duckduckgo.com', 70],
  ['search.brave.com', 70],
  ['roblox.com', 220],
  ['steamcommunity.com', 120],
  ['store.steampowered.com', 130],
  ['indeed.com', 105],
  ['glassdoor.com', 105],
  ['coursera.org', 110],
  ['udemy.com', 120],
  ['khanacademy.org', 100],
  ['localhost', 70],
  ['127.0.0.1', 70],
];

const DEFAULT_HOST_MB = 62;
const MIN_HOST_MB = 45;
const MAX_HOST_MB = 90;

function lookupHostMb(domain) {
  if (!domain || domain === 'unknown') return MIN_HOST_MB;
  const host = domain.toLowerCase();
  for (let i = 0; i < HOST_WEIGHTS.length; i++) {
    const [suffix, mb] = HOST_WEIGHTS[i];
    if (host === suffix || host.endsWith('.' + suffix)) return mb;
  }
  // Deterministic, plausible spread for unknown hosts (45–90 MB).
  return MIN_HOST_MB + (hashString(host) % (MAX_HOST_MB - MIN_HOST_MB + 1));
}

function baseMbForTab(tab, domain) {
  if (domain === 'extension page') return 22;
  if (domain.startsWith('file://')) return 55;
  if (domain.startsWith('chrome://') || domain.startsWith('edge://') || domain.startsWith('about:')) {
    return 22;
  }
  let mb = lookupHostMb(domain);

  // Path hints: streaming, docs, design canvases and PDFs weigh more.
  const url = (tab.url || '').toLowerCase();
  if (/\/watch|\/shorts|\/live|\/reel|\/video/.test(url)) mb += 30;
  if (/\/document\/|\/spreadsheets\/|\/presentation\/|\/design\//.test(url)) mb += 20;
  if (url.endsWith('.pdf')) mb += 25;
  return mb;
}

/**
 * Estimated awake footprint for one tab in MB. `ignoreDiscard` returns the
 * hypothetical footprint of a frozen tab (used for "RAM saved" totals).
 */
export function estimateTabMb(tab, ignoreDiscard = false) {
  if (!tab) return 0;
  if (tab.discarded && !ignoreDiscard) return 0;
  const domain = extractDomain(tab.url);
  let mb = baseMbForTab(tab, domain);
  if (tab.audible) mb *= 1.3;
  if (tab.active) mb *= 1.1;
  if (tab.pinned) mb *= 1.03;
  mb = Math.round(mb / 5) * 5;
  if (mb < 10) mb = 10;
  if (mb > 700) mb = 700;
  return mb;
}

function describeTab(tab, timestamp) {
  const domain = extractDomain(tab.url);
  const discarded = Boolean(tab.discarded);
  const audible = Boolean(tab.audible);
  const active = Boolean(tab.active);
  const pinned = Boolean(tab.pinned);
  const ramMB = estimateTabMb(tab);
  const potentialMB = discarded ? estimateTabMb(tab, true) : ramMB;

  let idleMinutes = null;
  if (typeof tab.lastAccessed === 'number' && tab.lastAccessed > 0) {
    idleMinutes = Math.max(0, Math.floor((timestamp - tab.lastAccessed) / 60000));
  }

  let status = 'idle';
  let statusLabel = 'Idle';
  if (discarded) {
    status = 'frozen';
    statusLabel = 'Frozen';
  } else if (audible) {
    status = 'media';
    statusLabel = 'Playing Media';
  } else if (active) {
    status = 'active';
    statusLabel = 'Active';
  }

  // 0–100 heaviness/activity score.
  let impact = 0;
  if (!discarded) {
    impact = Math.min(42, ramMB * 0.11);
    if (audible) impact += 22;
    if (active) impact += 16;
    if (idleMinutes === null) impact += 4;
    else impact += Math.max(0, 12 - Math.min(12, idleMinutes / 12));
    if (pinned) impact += 2;
    impact = Math.max(1, Math.min(100, Math.round(impact)));
  }

  const title = String(tab.title || '').replace(/\s+/g, ' ').trim();

  return {
    id: tab.id,
    windowId: tab.windowId,
    index: tab.index,
    groupId: typeof tab.groupId === 'number' ? tab.groupId : TAB_GROUP_ID_NONE,
    title: title || domain || 'Untitled tab',
    url: tab.url || '',
    domain,
    favIconUrl: tab.favIconUrl || '',
    pinned,
    active,
    audible,
    discarded,
    autoDiscardable: tab.autoDiscardable !== false,
    status,
    statusLabel,
    lastAccessed: tab.lastAccessed || 0,
    idleMinutes,
    estimatedRamMB: ramMB,
    potentialMB,
    impact,
    isDuplicate: false,
    duplicateCount: 0,
  };
}

/* ------------------------------------------------------------------ */
/* Analysis                                                            */
/* ------------------------------------------------------------------ */

/**
 * Aggregate described tabs into domain cards, best impact first.
 * Exported so the dashboard can re-aggregate filtered results client-side.
 */
export function buildDomainGroups(tabInfos, sortMode = 'impact') {
  const map = new Map();
  for (let i = 0; i < tabInfos.length; i++) {
    const tab = tabInfos[i];
    let group = map.get(tab.domain);
    if (!group) {
      group = {
        domain: tab.domain,
        color: colorForDomain(tab.domain),
        tabs: [],
        count: 0,
        ramMB: 0,
        savedMB: 0,
        impact: 0,
        awake: 0,
        frozen: 0,
        media: 0,
        pinned: 0,
      };
      map.set(tab.domain, group);
    }
    group.tabs.push(tab);
  }

  const groups = [];
  for (const group of map.values()) {
    group.count = group.tabs.length;
    for (const tab of group.tabs) {
      group.ramMB += tab.estimatedRamMB;
      group.savedMB += tab.potentialMB - tab.estimatedRamMB;
      group.impact += tab.impact;
      if (tab.discarded) group.frozen++;
      else group.awake++;
      if (tab.audible) group.media++;
      if (tab.pinned) group.pinned++;
    }
    group.tabs.sort((a, b) => b.impact - a.impact || a.index - b.index);
    groups.push(group);
  }

  if (sortMode === 'tabs') {
    groups.sort((a, b) => b.count - a.count || b.ramMB - a.ramMB || a.domain.localeCompare(b.domain));
  } else if (sortMode === 'name') {
    groups.sort((a, b) => a.domain.localeCompare(b.domain));
  } else if (sortMode === 'saved') {
    groups.sort((a, b) => b.savedMB - a.savedMB || b.count - a.count);
  } else {
    groups.sort((a, b) => b.impact - a.impact || b.ramMB - a.ramMB || b.count - a.count || a.domain.localeCompare(b.domain));
  }
  return groups;
}

function isDuplicateCandidate(url) {
  return WEB_PROTOCOLS.has(protocolOf(url));
}

/**
 * Pure, synchronous analysis of a chrome.tabs.query() result.
 * One pass to describe tabs, one Map pass for exact-URL duplicates.
 */
export function analyzeTabs(tabs, options = {}) {
  const timestamp = options.now || Date.now();
  const infos = new Array(tabs.length);
  for (let i = 0; i < tabs.length; i++) infos[i] = describeTab(tabs[i], timestamp);

  const byUrl = new Map();
  for (const info of infos) {
    if (!info.url || !isDuplicateCandidate(info.url)) continue;
    let list = byUrl.get(info.url);
    if (!list) {
      list = [];
      byUrl.set(info.url, list);
    }
    list.push(info);
  }

  const duplicates = [];
  let duplicateTabCount = 0;
  for (const [url, group] of byUrl) {
    if (group.length < 2) continue;
    duplicates.push({ url, count: group.length, tabIds: group.map((tab) => tab.id) });
    duplicateTabCount += group.length - 1;
    for (const info of group) {
      info.isDuplicate = true;
      info.duplicateCount = group.length - 1;
    }
  }
  duplicates.sort((a, b) => b.count - a.count || a.url.localeCompare(b.url));

  let awake = 0;
  let frozen = 0;
  let media = 0;
  let focused = 0;
  let pinned = 0;
  let ramUsedMB = 0;
  let ramSavedMB = 0;
  const windowIds = new Set();
  for (const info of infos) {
    if (info.discarded) frozen++;
    else awake++;
    if (info.audible) media++;
    if (info.active) focused++;
    if (info.pinned) pinned++;
    if (info.windowId != null) windowIds.add(info.windowId);
    ramUsedMB += info.estimatedRamMB;
    ramSavedMB += info.potentialMB - info.estimatedRamMB;
  }

  const domains = buildDomainGroups(infos);
  const heaviest = domains.length ? domains[0].domain : null;

  return {
    tabs: infos,
    domains,
    duplicates,
    stats: {
      total: infos.length,
      awake,
      frozen,
      focused,
      media,
      pinned,
      windows: windowIds.size,
      duplicates: duplicates.length,
      duplicateTabs: duplicateTabCount,
      ramUsedMB,
      ramSavedMB,
      domains: domains.length,
      heaviestDomain: heaviest,
      averageRamMB: awake ? Math.round(ramUsedMB / awake) : 0,
    },
    generatedAt: timestamp,
  };
}

/* ------------------------------------------------------------------ */
/* Query / action helpers                                              */
/* ------------------------------------------------------------------ */

function isGroupableTab(tab) {
  if (tab.pinned) return false;
  const protocol = protocolOf(tab.url || '');
  if (!protocol || INTERNAL_PROTOCOLS.has(protocol)) return false;
  return true;
}

function isDiscardableTab(tab) {
  if (!tab || tab.id == null) return false;
  if (tab.pinned || tab.active || tab.audible || tab.discarded) return false;
  if (tab.autoDiscardable === false) return false;
  if (tab.status === 'loading') return false;
  return WEB_PROTOCOLS.has(protocolOf(tab.url || ''));
}

async function queryTabs(scope) {
  return scope.windowId == null
    ? chrome.tabs.query({ currentWindow: true })
    : chrome.tabs.query({ windowId: scope.windowId });
}

/**
 * Group unpinned tabs in one window by domain.
 * Domains with a single tab are left untouched.
 */
export async function groupTabsByDomain(options = {}) {
  const started = nowMs();
  const windowId = options.windowId;
  const allTabs = await queryTabs({ windowId });
  const resolvedWindowId = windowId != null ? windowId : allTabs[0] ? allTabs[0].windowId : null;

  let pinnedCount = 0;
  const groupMembership = new Map(); // groupId -> tab count in this window
  const buckets = new Map(); // domain -> tabs

  for (let i = 0; i < allTabs.length; i++) {
    const tab = allTabs[i];
    if (tab.pinned) pinnedCount++;
    if (typeof tab.groupId === 'number' && tab.groupId !== TAB_GROUP_ID_NONE) {
      groupMembership.set(tab.groupId, (groupMembership.get(tab.groupId) || 0) + 1);
    }
    if (!isGroupableTab(tab)) continue;
    const domain = extractDomain(tab.url);
    if (!domain || domain === 'unknown' || domain === 'extension page') continue;
    let list = buckets.get(domain);
    if (!list) {
      list = [];
      buckets.set(domain, list);
    }
    list.push(tab);
  }

  const planned = [];
  for (const [domain, tabs] of buckets) {
    if (tabs.length < 2) continue;
    planned.push({ domain, tabs, color: colorForDomain(domain) });
  }
  planned.sort((a, b) => b.tabs.length - a.tabs.length || a.domain.localeCompare(b.domain));

  if (planned.length === 0) {
    return {
      tabsGrouped: 0,
      groups: 0,
      failures: 0,
      durationMs: nowMs() - started,
      windowId: resolvedWindowId,
    };
  }

  // One batched grouping round (independent domains in parallel).
  const settled = await Promise.all(
    planned.map(async (plan) => {
      const groupIds = new Set(plan.tabs.map((tab) => tab.groupId ?? TAB_GROUP_ID_NONE));
      const onlyGroup = groupIds.size === 1 ? groupIds.values().next().value : TAB_GROUP_ID_NONE;
      const reusable =
        onlyGroup !== TAB_GROUP_ID_NONE && groupMembership.get(onlyGroup) === plan.tabs.length;
      try {
        const groupId = reusable
          ? onlyGroup
          : await chrome.tabs.group({ tabIds: plan.tabs.map((tab) => tab.id) });
        return {
          domain: plan.domain,
          groupId,
          color: plan.color,
          size: plan.tabs.length,
          reused: reusable,
        };
      } catch (error) {
        return {
          domain: plan.domain,
          error: error && error.message ? error.message : String(error),
        };
      }
    })
  );

  const created = settled.filter((result) => result.groupId != null);
  const failures = settled.length - created.length;

  if (created.length === 0) {
    return {
      tabsGrouped: 0,
      groups: 0,
      failures,
      durationMs: nowMs() - started,
      windowId: resolvedWindowId,
    };
  }

  // One batched metadata round: titles + deterministic colors.
  await Promise.allSettled(
    created.map((result) =>
      chrome.tabGroups.update(result.groupId, { title: result.domain, color: result.color })
    )
  );

  // Bring the biggest groups to the front, right after pinned tabs.
  // Moving back-to-front with a fixed index preserves the desired order.
  const ordered = created.slice().sort((a, b) => b.size - a.size || a.domain.localeCompare(b.domain));
  let moveFailures = 0;
  for (let i = ordered.length - 1; i >= 0; i--) {
    try {
      await chrome.tabGroups.move(ordered[i].groupId, { index: pinnedCount });
    } catch {
      moveFailures++;
    }
  }

  return {
    tabsGrouped: created.reduce((sum, result) => sum + result.size, 0),
    groups: created.length,
    failures: failures + moveFailures,
    durationMs: nowMs() - started,
    windowId: resolvedWindowId,
  };
}

/** Group same-domain tabs across every normal window (dashboard action). */
export async function groupTabsEverywhere() {
  const started = nowMs();
  let windows = [];
  try {
    windows = await chrome.windows.getAll({ windowTypes: ['normal'] });
  } catch {
    windows = [];
  }
  if (windows.length === 0) {
    const single = await groupTabsByDomain();
    return { tabsGrouped: single.tabsGrouped, groups: single.groups, failures: single.failures, windows: 1, durationMs: nowMs() - started };
  }
  const results = await Promise.allSettled(
    windows.filter((win) => win.id != null).map((win) => groupTabsByDomain({ windowId: win.id }))
  );
  let tabsGrouped = 0;
  let groups = 0;
  let failures = 0;
  let ok = 0;
  for (const result of results) {
    if (result.status === 'fulfilled') {
      ok++;
      tabsGrouped += result.value.tabsGrouped;
      groups += result.value.groups;
      failures += result.value.failures;
    } else {
      failures++;
    }
  }
  return { tabsGrouped, groups, failures, windows: ok, durationMs: nowMs() - started };
}

/**
 * Discard (freeze) every idle, unpinned, non-audible, non-active tab.
 * Omit windowId to cover every open window.
 */
export async function freezeIdleTabs(options = {}) {
  const started = nowMs();
  const tabs =
    options.windowId == null ? await chrome.tabs.query({}) : await chrome.tabs.query({ windowId: options.windowId });
  const candidates = tabs.filter(isDiscardableTab);
  let freedMB = 0;
  for (const tab of candidates) freedMB += estimateTabMb(tab, true);

  if (candidates.length === 0) {
    return { frozen: 0, failed: 0, candidates: 0, freedMB: 0, durationMs: nowMs() - started };
  }

  const results = await Promise.allSettled(candidates.map((tab) => chrome.tabs.discard(tab.id)));
  let frozen = 0;
  let failed = 0;
  for (const result of results) {
    // chrome.tabs.discard resolves on success and rejects when Chrome refuses.
    if (result.status === 'fulfilled') frozen++;
    else failed++;
  }
  return {
    frozen,
    failed,
    candidates: candidates.length,
    freedMB: frozen > 0 ? Math.round((freedMB * frozen) / candidates.length) : 0,
    durationMs: nowMs() - started,
  };
}

/** Close exact-URL duplicates, keeping pinned/active/newest tabs. */
export async function closeDuplicateTabs() {
  const started = nowMs();
  const tabs = await chrome.tabs.query({});
  const byUrl = new Map();
  for (const tab of tabs) {
    if (!tab.url || !isDuplicateCandidate(tab.url)) continue;
    let list = byUrl.get(tab.url);
    if (!list) {
      list = [];
      byUrl.set(tab.url, list);
    }
    list.push(tab);
  }
  const removeIds = [];
  for (const group of byUrl.values()) {
    if (group.length < 2) continue;
    let keep = group.find((tab) => tab.pinned) || group.find((tab) => tab.active);
    if (!keep) {
      keep = group.reduce((best, tab) => ((tab.lastAccessed || 0) > (best.lastAccessed || 0) ? tab : best));
    }
    for (const tab of group) {
      if (tab.id !== keep.id && !tab.pinned) removeIds.push(tab.id);
    }
  }
  if (removeIds.length > 0) await chrome.tabs.remove(removeIds);
  return { closed: removeIds.length, durationMs: nowMs() - started };
}

/** Focus a tab and raise its window. */
export async function focusTab(tabId, windowId) {
  await chrome.tabs.update(tabId, { active: true });
  if (typeof windowId === 'number') {
    try {
      await chrome.windows.update(windowId, { focused: true });
    } catch {
      /* window may have closed */
    }
  }
}

/** Discard one tab. Throws if Chrome refuses. */
export async function freezeTab(tabId) {
  return chrome.tabs.discard(tabId);
}

/** Close one tab. */
export async function closeTab(tabId) {
  return chrome.tabs.remove(tabId);
}

/** Open the dashboard, or focus the existing instance. */
export async function openDashboard() {
  const url = chrome.runtime.getURL(DASHBOARD_PATH);
  const existing = await chrome.tabs.query({ url });
  if (existing.length > 0) {
    await focusTab(existing[0].id, existing[0].windowId);
    return { focused: true };
  }
  await chrome.tabs.create({ url });
  return { focused: false };
}

/* ------------------------------------------------------------------ */
/* Formatting                                                          */
/* ------------------------------------------------------------------ */

export function formatMb(mb) {
  const value = Number(mb) || 0;
  if (value >= 1024) {
    const gb = value / 1024;
    return `${gb >= 10 ? Math.round(gb) : gb.toFixed(1).replace(/\.0$/, '')} GB`;
  }
  return `${Math.round(value)} MB`;
}

export function formatRamBadge(mb) {
  const value = Number(mb) || 0;
  return value <= 0 ? '0 MB' : `~${Math.round(value)} MB`;
}

export function formatDuration(ms) {
  const value = Number(ms);
  if (!Number.isFinite(value) || value < 0) return '—';
  return value < 10 ? `${value.toFixed(1)} ms` : `${Math.round(value)} ms`;
}

export function formatIdle(minutes) {
  if (minutes === null || minutes === undefined || !Number.isFinite(minutes)) return '—';
  if (minutes < 1) return 'now';
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h`;
  return `${Math.floor(hours / 24)}d`;
}
