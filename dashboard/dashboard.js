import {
  analyzeTabs,
  buildDomainGroups,
  closeDuplicateTabs,
  closeTab,
  focusTab,
  formatDuration,
  formatIdle,
  formatMb,
  freezeIdleTabs,
  freezeTab,
  groupTabsEverywhere,
} from '../utils/tabEngine.js';

const byId = (id) => document.getElementById(id);

const ui = {
  btnRefresh: byId('btnRefresh'),
  btnGroup: byId('btnGroup'),
  btnFreezeAll: byId('btnFreezeAll'),
  btnDuplicates: byId('btnDuplicates'),
  duplicateBadge: byId('duplicateBadge'),
  mTotal: byId('mTotal'),
  mTotalSub: byId('mTotalSub'),
  mActive: byId('mActive'),
  mActiveSub: byId('mActiveSub'),
  mFrozen: byId('mFrozen'),
  mFrozenSub: byId('mFrozenSub'),
  mRam: byId('mRam'),
  mRamSub: byId('mRamSub'),
  mSaved: byId('mSaved'),
  mSavedSub: byId('mSavedSub'),
  summaryNote: byId('summaryNote'),
  dupStrip: byId('dupStrip'),
  dupSummary: byId('dupSummary'),
  dupList: byId('dupList'),
  search: byId('search'),
  sort: byId('sort'),
  resultCount: byId('resultCount'),
  domains: byId('domains'),
  toast: byId('toast'),
};

const GROUP_HEX = {
  blue: '#3b82f6',
  cyan: '#22d3ee',
  green: '#22c55e',
  yellow: '#eab308',
  orange: '#f97316',
  pink: '#ec4899',
  purple: '#a855f7',
  red: '#ef4444',
};

const SVG_NS = 'http://www.w3.org/2000/svg';

const ICON_PATHS = {
  focus: [
    ['circle', { cx: 12, cy: 12, r: 7.5 }],
    ['circle', { cx: 12, cy: 12, r: 2.1 }],
    ['path', { d: 'M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3' }],
  ],
  freeze: [
    ['path', { d: 'M12 2.5v19' }],
    ['path', { d: 'M4.2 6.9l15.6 10.2' }],
    ['path', { d: 'M19.8 6.9L4.2 17.1' }],
  ],
  close: [['path', { d: 'M6 6l12 12M18 6L6 18' }]],
  pin: [
    ['path', { d: 'M9.5 3.5h5l-.8 5.6 2.8 2.7v2.2H7.5v-2.2l2.8-2.7-.8-5.6z' }],
    ['path', { d: 'M12 14v6.5' }],
  ],
  chevron: [['path', { d: 'M6 9l6 6 6-6' }]],
};

const state = {
  data: null,
  tabById: new Map(),
  query: '',
  sort: 'impact',
  collapsed: new Set(),
  busy: false,
  loading: false,
  queued: false,
  dirty: false,
  refreshTimer: 0,
  toastTimer: 0,
};

/* ------------------------------- helpers ------------------------------- */

function createElement(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function errorText(error) {
  return error && error.message ? error.message : String(error);
}

function truncate(text, max) {
  const value = String(text || '');
  return value.length > max ? `${value.slice(0, max - 1)}…` : value;
}

function makeIcon(name) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.7');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');

  for (const [tag, attrs] of ICON_PATHS[name] || []) {
    const child = document.createElementNS(SVG_NS, tag);
    for (const [key, value] of Object.entries(attrs)) child.setAttribute(key, String(value));
    svg.appendChild(child);
  }
  return svg;
}

function hashHue(text) {
  let hash = 0;
  const value = String(text || '');
  for (let i = 0; i < value.length; i++) hash = (hash * 31 + value.charCodeAt(i)) >>> 0;
  return hash % 360;
}

function compactUrl(url) {
  if (!url) return '';
  try {
    const parsed = new URL(url);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      const host = parsed.hostname.replace(/^www\./, '');
      const path = `${parsed.pathname}${parsed.search}${parsed.hash}`;
      return path === '/' ? host : `${host}${path}`;
    }
    return url;
  } catch {
    return url;
  }
}

function canFreeze(info) {
  if (!info || info.discarded || info.active) return false;
  if (info.autoDiscardable === false) return false;
  return /^(https?|file):/i.test(info.url);
}

function ramBadgeClass(info) {
  if (info.discarded) return 'ram ram--zero';
  if (info.estimatedRamMB >= 240) return 'ram ram--high';
  if (info.estimatedRamMB >= 120) return 'ram ram--mid';
  return 'ram';
}

function toast(message, tone = 'info') {
  clearTimeout(state.toastTimer);
  ui.toast.textContent = message;
  ui.toast.dataset.tone = tone;
  ui.toast.classList.add('is-visible');
  state.toastTimer = setTimeout(() => ui.toast.classList.remove('is-visible'), 3600);
}

/* ------------------------------ rendering ------------------------------ */

function createFavicon(info) {
  const wrap = createElement('span', 'favicon');
  wrap.style.setProperty('--fav-hue', String(hashHue(info.domain)));
  const initial = (info.domain.replace(/[^a-z0-9]/gi, '')[0] || '?').toUpperCase();
  wrap.appendChild(createElement('span', 'favicon-letter', initial));

  if (info.favIconUrl) {
    const img = document.createElement('img');
    img.className = 'favicon-img';
    img.alt = '';
    img.width = 16;
    img.height = 16;
    img.loading = 'lazy';
    img.decoding = 'async';
    img.referrerPolicy = 'no-referrer';
    img.addEventListener('load', () => wrap.classList.add('has-icon'), { once: true });
    img.addEventListener('error', () => img.remove(), { once: true });
    img.src = info.favIconUrl;
    wrap.appendChild(img);
  }
  return wrap;
}

function createActionButton(action, label, title) {
  const button = createElement('button', `act act--${action}`);
  button.type = 'button';
  button.dataset.act = action;
  button.title = title;
  button.setAttribute('aria-label', label);
  button.appendChild(makeIcon(action));
  return button;
}

function createTabRow(info) {
  const row = createElement('li', 'tab-row');
  row.dataset.tabId = String(info.id);

  const titleLine = createElement('div', 'tab-title-line');
  const title = createElement('span', 'tab-title', info.title);
  title.title = info.title;
  titleLine.appendChild(title);

  if (info.pinned) {
    const pin = makeIcon('pin');
    pin.classList.add('pin-icon');
    pin.setAttribute('aria-label', 'Pinned');
    titleLine.appendChild(pin);
  }

  if (info.isDuplicate) {
    const dup = createElement('span', 'dup-pill', `×${info.duplicateCount + 1}`);
    dup.title = `${info.duplicateCount + 1} tabs share this exact URL`;
    titleLine.appendChild(dup);
  }

  const idle = info.idleMinutes === null ? null : formatIdle(info.idleMinutes);
  let stateText;
  if (info.status === 'active') stateText = 'focused now';
  else if (info.status === 'media') stateText = 'playing audio';
  else if (info.status === 'frozen') stateText = idle ? `frozen · idle ${idle}` : 'frozen';
  else stateText = idle ? `idle ${idle}` : 'idle';

  const meta = createElement('div', 'tab-meta');
  const url = createElement('span', 'tab-url', compactUrl(info.url));
  url.title = info.url;
  meta.append(url, createElement('span', 'tab-dot', '·'), createElement('span', 'tab-state', stateText));

  const tabInfo = createElement('div', 'tab-info');
  tabInfo.append(titleLine, meta);

  const badges = createElement('div', 'tab-badges');
  badges.appendChild(createElement('span', `pill status--${info.status}`, info.statusLabel));
  const ram = createElement(
    'span',
    ramBadgeClass(info),
    info.discarded ? '0 MB' : `~${formatMb(info.estimatedRamMB)}`
  );
  ram.title = info.discarded
    ? `Frozen — about ${formatMb(info.potentialMB)} reclaimed`
    : `Estimated awake footprint${info.audible ? ' while playing media' : ''}`;
  badges.appendChild(ram);

  const actions = createElement('div', 'tab-actions');
  const focusButton = createActionButton(
    'focus',
    info.active ? 'Tab already focused' : `Focus tab on ${info.domain}`,
    info.active ? 'This tab is already focused' : 'Bring this tab to the front'
  );
  focusButton.disabled = info.active;

  const freezeButton = createActionButton(
    'freeze',
    `Freeze tab on ${info.domain}`,
    info.discarded
      ? 'Tab is already frozen'
      : info.active
        ? 'Chrome cannot freeze the focused tab'
        : info.autoDiscardable === false
          ? 'This tab is marked as non-discardable'
          : `Freeze this tab and free ~${formatMb(info.estimatedRamMB)}`
  );
  freezeButton.disabled = !canFreeze(info);

  const closeButton = createActionButton('close', `Close tab on ${info.domain}`, 'Close this tab');

  actions.append(focusButton, freezeButton, closeButton);
  row.append(createFavicon(info), tabInfo, badges, actions);
  return row;
}

function createDomainCard(group, index) {
  const card = createElement('article', 'domain');
  card.dataset.domain = group.domain;

  const forcedOpen = state.query.trim().length > 0;
  const collapsed = state.collapsed.has(group.domain) && !forcedOpen;
  card.classList.toggle('is-collapsed', collapsed);

  const listId = `domain-list-${index}`;
  const head = createElement('header', 'domain-head');

  const toggle = createElement('button', 'domain-toggle');
  toggle.type = 'button';
  toggle.dataset.act = 'toggle';
  toggle.dataset.domain = group.domain;
  toggle.setAttribute('aria-expanded', String(!collapsed));
  toggle.setAttribute('aria-controls', listId);
  toggle.setAttribute('aria-label', `${collapsed ? 'Expand' : 'Collapse'} ${group.domain}`);
  toggle.appendChild(makeIcon('chevron'));

  const swatch = createElement('span', 'domain-swatch');
  swatch.style.background = GROUP_HEX[group.color] || GROUP_HEX.blue;
  swatch.setAttribute('aria-hidden', 'true');

  const nameWrap = createElement('div', 'domain-name');
  nameWrap.appendChild(createElement('h2', null, group.domain));
  const parts = [
    `${group.count} tab${group.count === 1 ? '' : 's'}`,
    `${group.awake} active`,
    `${group.frozen} frozen`,
  ];
  if (group.media > 0) parts.push(`${group.media} playing`);
  nameWrap.appendChild(createElement('p', null, parts.join(' · ')));

  const meta = createElement('div', 'domain-meta');
  if (group.media > 0) {
    const mediaPill = createElement('span', 'pill status--media domain-media', `${group.media} playing`);
    meta.appendChild(mediaPill);
  }
  const domainRam = createElement('span', 'domain-ram', group.ramMB > 0 ? `~${formatMb(group.ramMB)}` : '0 MB');
  domainRam.title =
    group.savedMB > 0
      ? `Estimated active memory. ${formatMb(group.savedMB)} more reclaimed by frozen tabs.`
      : 'Estimated active memory for this domain';
  meta.appendChild(domainRam);

  head.append(toggle, swatch, nameWrap, meta);

  const list = createElement('ul', 'tab-list');
  list.id = listId;
  list.hidden = collapsed;
  const fragment = document.createDocumentFragment();
  for (const tab of group.tabs) fragment.appendChild(createTabRow(tab));
  list.appendChild(fragment);

  card.append(head, list);
  return card;
}

function createStateCard(message, showSpinner = false) {
  const card = createElement('div', 'state-card');
  if (showSpinner) {
    const spinner = createElement('span', 'spinner');
    spinner.setAttribute('aria-hidden', 'true');
    card.appendChild(spinner);
  }
  card.appendChild(createElement('p', null, message));
  return card;
}

function renderSummary(data) {
  const { stats } = data;

  ui.mTotal.textContent = String(stats.total);
  ui.mTotalSub.textContent = `${stats.pinned} pinned · ${stats.windows} window${
    stats.windows === 1 ? '' : 's'
  }`;

  ui.mActive.textContent = String(stats.awake);
  ui.mActiveSub.textContent = `${stats.focused} focused now · ${stats.media} playing`;

  ui.mFrozen.textContent = String(stats.frozen);
  ui.mFrozenSub.textContent =
    stats.frozen > 0 ? `${formatMb(stats.ramSavedMB)} reclaimed` : 'none frozen';

  ui.mRam.textContent = formatMb(stats.ramUsedMB);
  ui.mRamSub.textContent =
    stats.awake > 0 ? `avg ~${stats.averageRamMB} MB per awake tab` : 'no awake tabs';

  ui.mSaved.textContent = formatMb(stats.ramSavedMB);
  ui.mSavedSub.textContent = `from ${stats.frozen} frozen tab${stats.frozen === 1 ? '' : 's'}`;

  ui.summaryNote.textContent = `${stats.domains} domain${
    stats.domains === 1 ? '' : 's'
  } · ${stats.duplicates} duplicate URL${stats.duplicates === 1 ? '' : 's'} (${stats.duplicateTabs} extra tab${
    stats.duplicateTabs === 1 ? '' : 's'
  }) · estimates update live`;

  ui.duplicateBadge.textContent = String(stats.duplicateTabs);
  ui.btnDuplicates.title =
    stats.duplicateTabs > 0
      ? `Close ${stats.duplicateTabs} extra tab${stats.duplicateTabs === 1 ? '' : 's'}, keeping one copy of each URL`
      : 'No duplicate tabs to close';
  const title = `TabPulse — ${stats.total} tab${stats.total === 1 ? '' : 's'}`;
  // Only write when it actually changes: a title edit fires tabs.onUpdated for
  // this tab, which would otherwise queue a self-triggered refresh.
  if (document.title !== title) document.title = title;
}

function renderDuplicates(data) {
  if (data.duplicates.length === 0) {
    ui.dupStrip.hidden = true;
    ui.dupList.replaceChildren();
    ui.dupSummary.textContent = '';
    return;
  }

  ui.dupStrip.hidden = false;
  ui.dupSummary.textContent = `${data.duplicates.length} URL${
    data.duplicates.length === 1 ? '' : 's'
  } · ${data.stats.duplicateTabs} extra tab${data.stats.duplicateTabs === 1 ? '' : 's'}`;

  const max = 12;
  const fragment = document.createDocumentFragment();
  for (const dup of data.duplicates.slice(0, max)) {
    const item = createElement('li', 'dup-item');
    const url = createElement('span', 'dup-url', dup.url);
    url.title = dup.url;
    item.append(url, createElement('span', 'dup-count', `×${dup.count}`));
    fragment.appendChild(item);
  }
  if (data.duplicates.length > max) {
    fragment.appendChild(
      createElement('li', 'dup-more', `+ ${data.duplicates.length - max} more duplicate URLs`)
    );
  }
  ui.dupList.replaceChildren(fragment);
}

function render() {
  const data = state.data;
  if (!data) return;

  renderSummary(data);
  renderDuplicates(data);

  const query = state.query.trim().toLowerCase();
  let tabs = data.tabs;
  if (query) {
    tabs = tabs.filter(
      (tab) =>
        tab.title.toLowerCase().includes(query) ||
        tab.url.toLowerCase().includes(query) ||
        tab.domain.toLowerCase().includes(query)
    );
  }

  const groups = buildDomainGroups(tabs, state.sort);
  const fragment = document.createDocumentFragment();

  if (groups.length === 0) {
    fragment.appendChild(
      createStateCard(
        data.tabs.length === 0
          ? 'No tabs open. A rare and beautiful thing.'
          : `No tabs match “${truncate(state.query.trim(), 40)}”.`
      )
    );
  } else {
    groups.forEach((group, index) => fragment.appendChild(createDomainCard(group, index)));
  }

  ui.domains.replaceChildren(fragment);
  ui.resultCount.textContent = `${groups.length} domain${groups.length === 1 ? '' : 's'} · ${tabs.length} tab${
    tabs.length === 1 ? '' : 's'
  }`;
  refreshButtons();
}

function refreshButtons() {
  const busy = state.busy;
  ui.btnGroup.disabled = busy;
  ui.btnRefresh.disabled = busy || state.loading;
  ui.btnFreezeAll.disabled = busy;
  ui.btnDuplicates.disabled = busy || !state.data || state.data.stats.duplicateTabs === 0;
}

/* -------------------------------- data --------------------------------- */

async function load() {
  if (state.loading) {
    state.queued = true;
    return false;
  }
  state.loading = true;
  refreshButtons();

  try {
    const tabs = await chrome.tabs.query({});
    state.data = analyzeTabs(tabs);
    state.tabById = new Map(state.data.tabs.map((tab) => [tab.id, tab]));
    render();
    return true;
  } catch (error) {
    if (!state.data) {
      ui.domains.replaceChildren(createStateCard(`Could not read tabs: ${errorText(error)}`));
    }
    toast(`Could not read tabs: ${errorText(error)}`, 'error');
    return false;
  } finally {
    state.loading = false;
    if (state.queued) {
      state.queued = false;
      scheduleRefresh();
    } else if (state.dirty && !document.hidden) {
      // Events that arrived mid-load were deferred; consume them now instead
      // of waiting for the next visibility change.
      state.dirty = false;
      scheduleRefresh();
    }
    refreshButtons();
  }
}

function scheduleRefresh() {
  if (state.busy || state.loading || document.hidden) {
    state.dirty = true;
    return;
  }
  clearTimeout(state.refreshTimer);
  state.refreshTimer = setTimeout(() => {
    state.refreshTimer = 0;
    load();
  }, 200);
}

/* ------------------------------- actions ------------------------------- */

function setBusy(next) {
  state.busy = next;
  document.body.classList.toggle('is-busy', next);
  refreshButtons();
}

async function runTabAction(button) {
  if (state.busy) return;

  const row = button.closest('.tab-row');
  const tabId = row ? Number(row.dataset.tabId) : NaN;
  const info = state.tabById.get(tabId);
  if (!info) return;

  const action = button.dataset.act;

  if (action === 'focus') {
    try {
      await focusTab(info.id, info.windowId);
    } catch (error) {
      toast(`Could not focus tab: ${errorText(error)}`, 'error');
    }
    return;
  }

  setBusy(true);
  button.disabled = true;

  try {
    if (action === 'freeze') {
      await freezeTab(info.id);
      toast(`Froze ${info.domain} · ~${formatMb(info.estimatedRamMB)} reclaimed`, 'ok');
    } else if (action === 'close') {
      await closeTab(info.id);
      toast(`Closed ${truncate(info.title, 70)}`, 'ok');
    }
    await load();
  } catch (error) {
    toast(`${action === 'freeze' ? 'Freeze' : 'Close'} failed: ${errorText(error)}`, 'error');
    if (action === 'freeze' && canFreeze(info)) button.disabled = false;
  } finally {
    setBusy(false);
    if (state.dirty) {
      state.dirty = false;
      scheduleRefresh();
    }
  }
}

async function handleGroup() {
  if (state.busy) return;
  setBusy(true);
  toast('Grouping same-domain tabs across windows…', 'info');

  try {
    const result = await groupTabsEverywhere();
    await load();
    if (result.tabsGrouped > 0) {
      toast(
        `Grouped ${result.tabsGrouped} tabs into ${result.groups} group${
          result.groups === 1 ? '' : 's'
        } across ${result.windows} window${result.windows === 1 ? '' : 's'} in ${formatDuration(
          result.durationMs
        )}`,
        'ok'
      );
    } else {
      toast(`Nothing to group — no domain has 2+ tabs. ${formatDuration(result.durationMs)}`, 'ok');
    }
  } catch (error) {
    toast(`Grouping failed: ${errorText(error)}`, 'error');
  } finally {
    setBusy(false);
    if (state.dirty) {
      state.dirty = false;
      scheduleRefresh();
    }
  }
}

async function handleFreezeAll() {
  if (state.busy) return;
  setBusy(true);
  toast('Freezing idle tabs across all windows…', 'info');

  try {
    const result = await freezeIdleTabs();
    await load();
    if (result.candidates === 0) {
      toast('No idle tabs to freeze — all clear.', 'ok');
    } else if (result.frozen === 0) {
      toast(
        `Chrome kept ${result.candidates} tab${result.candidates === 1 ? '' : 's'} awake · ${formatDuration(
          result.durationMs
        )}`,
        'warn'
      );
    } else {
      toast(
        `Froze ${result.frozen} of ${result.candidates} idle tabs · ~${formatMb(
          result.freedMB
        )} reclaimed in ${formatDuration(result.durationMs)}`,
        'ok'
      );
    }
  } catch (error) {
    toast(`Freeze failed: ${errorText(error)}`, 'error');
  } finally {
    setBusy(false);
    if (state.dirty) {
      state.dirty = false;
      scheduleRefresh();
    }
  }
}

async function handleCloseDuplicates() {
  if (state.busy || !state.data) return;
  const extra = state.data.stats.duplicateTabs;
  if (extra === 0) return;

  const confirmed = window.confirm(
    `Close ${extra} duplicate tab${extra === 1 ? '' : 's'}?\n\nPinned tabs are kept, and one copy of each URL stays open.`
  );
  if (!confirmed) return;

  setBusy(true);
  try {
    const result = await closeDuplicateTabs();
    await load();
    toast(
      `Closed ${result.closed} duplicate tab${result.closed === 1 ? '' : 's'} in ${formatDuration(
        result.durationMs
      )}`,
      'ok'
    );
  } catch (error) {
    toast(`Could not close duplicates: ${errorText(error)}`, 'error');
  } finally {
    setBusy(false);
    if (state.dirty) {
      state.dirty = false;
      scheduleRefresh();
    }
  }
}

async function handleRefresh() {
  if (state.busy) return;
  const started = performance.now();
  ui.btnRefresh.classList.add('is-spinning');
  try {
    const success = await load();
    if (success) toast(`Refreshed in ${formatDuration(performance.now() - started)}`, 'ok');
  } finally {
    ui.btnRefresh.classList.remove('is-spinning');
  }
}

/* ------------------------------ wiring --------------------------------- */

function handleDomainsClick(event) {
  const button = event.target.closest('button');
  if (!button) return;
  const action = button.dataset.act;

  if (action === 'toggle') {
    const domain = button.dataset.domain;
    const card = button.closest('.domain');
    const list = card ? card.querySelector('.tab-list') : null;
    if (!card || !list) return;
    const collapsed = state.collapsed.has(domain);
    if (collapsed) state.collapsed.delete(domain);
    else state.collapsed.add(domain);
    card.classList.toggle('is-collapsed', !collapsed);
    list.hidden = !collapsed;
    button.setAttribute('aria-expanded', String(collapsed));
    button.setAttribute('aria-label', `${collapsed ? 'Collapse' : 'Expand'} ${domain}`);
    return;
  }

  if (action === 'focus' || action === 'freeze' || action === 'close') {
    runTabAction(button);
  }
}

function isTypingTarget(target) {
  return (
    target instanceof HTMLElement &&
    (target.tagName === 'INPUT' ||
      target.tagName === 'SELECT' ||
      target.tagName === 'TEXTAREA' ||
      target.isContentEditable)
  );
}

function wireEvents() {
  ui.btnGroup.addEventListener('click', handleGroup);
  ui.btnFreezeAll.addEventListener('click', handleFreezeAll);
  ui.btnDuplicates.addEventListener('click', handleCloseDuplicates);
  ui.btnRefresh.addEventListener('click', handleRefresh);

  ui.domains.addEventListener('click', handleDomainsClick);

  ui.search.addEventListener('input', () => {
    state.query = ui.search.value;
    render();
  });

  ui.sort.addEventListener('change', () => {
    state.sort = ui.sort.value;
    render();
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === '/' && !isTypingTarget(event.target)) {
      event.preventDefault();
      ui.search.focus();
      return;
    }
    if (event.key === 'Escape' && document.activeElement === ui.search && ui.search.value) {
      ui.search.value = '';
      state.query = '';
      render();
    }
  });

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && state.dirty) {
      state.dirty = false;
      load();
    }
  });

  const tabEvents = [
    chrome.tabs.onCreated,
    chrome.tabs.onRemoved,
    chrome.tabs.onUpdated,
    chrome.tabs.onMoved,
    chrome.tabs.onActivated,
    chrome.tabs.onAttached,
    chrome.tabs.onDetached,
  ];
  for (const event of tabEvents) {
    if (event && typeof event.addListener === 'function') event.addListener(scheduleRefresh);
  }

  if (chrome.tabGroups) {
    const groupEvents = [chrome.tabGroups.onCreated, chrome.tabGroups.onUpdated, chrome.tabGroups.onRemoved];
    for (const event of groupEvents) {
      if (event && typeof event.addListener === 'function') event.addListener(scheduleRefresh);
    }
  }
}

wireEvents();
load();
