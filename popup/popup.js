import {
  analyzeTabs,
  formatDuration,
  formatMb,
  freezeIdleTabs,
  groupTabsByDomain,
  openDashboard,
} from '../utils/tabEngine.js';

const byId = (id) => document.getElementById(id);

const ui = {
  statTotal: byId('statTotal'),
  statAwake: byId('statAwake'),
  statFrozen: byId('statFrozen'),
  statDuplicates: byId('statDuplicates'),
  ramUsed: byId('ramUsed'),
  ramMeter: byId('ramMeter'),
  ramFill: byId('ramFill'),
  ramNote: byId('ramNote'),
  btnGroup: byId('btnGroup'),
  btnFreeze: byId('btnFreeze'),
  btnDashboard: byId('btnDashboard'),
  status: byId('status'),
  heavyList: byId('heavyList'),
  heavyTotal: byId('heavyTotal'),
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

let windowId = null;
let busy = true;
let data = null;
let refreshTimer = 0;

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

function setStatus(message, tone = 'muted') {
  ui.status.textContent = message;
  ui.status.dataset.tone = tone;
}

function setBusy(next) {
  busy = next;
  ui.btnGroup.disabled = next;
  ui.btnFreeze.disabled = next;
  ui.btnDashboard.disabled = next;
}

/* ------------------------------ rendering ------------------------------ */

function renderHeavy() {
  ui.heavyList.replaceChildren();
  if (!data) return;

  const heavy = data.domains.filter((domain) => domain.ramMB > 0).slice(0, 3);
  if (heavy.length === 0) {
    ui.heavyList.appendChild(createElement('li', 'heavy-empty', 'Nothing heavy open — nice.'));
    ui.heavyTotal.textContent = '0 MB';
    return;
  }

  const max = Math.max(...heavy.map((domain) => domain.ramMB));
  const fragment = document.createDocumentFragment();
  let topSum = 0;

  for (const domain of heavy) {
    topSum += domain.ramMB;
    const item = createElement('li', 'heavy-item');

    const swatch = createElement('span', 'heavy-swatch');
    swatch.style.background = GROUP_HEX[domain.color] || GROUP_HEX.blue;

    const label = createElement('span', 'heavy-domain', domain.domain);
    label.title = `${domain.count} tab${domain.count === 1 ? '' : 's'} · ~${formatMb(domain.ramMB)}`;

    const bar = createElement('span', 'heavy-bar');
    const fill = document.createElement('i');
    fill.style.width = `${Math.max(7, Math.round((domain.ramMB / max) * 100))}%`;
    fill.style.background = GROUP_HEX[domain.color] || GROUP_HEX.blue;
    bar.appendChild(fill);

    const ram = createElement('span', 'heavy-ram', `~${formatMb(domain.ramMB)}`);
    ram.title = domain.tabs.map((tab) => tab.statusLabel).join(', ');

    item.append(swatch, label, bar, ram);
    fragment.appendChild(item);
  }

  ui.heavyList.appendChild(fragment);
  ui.heavyTotal.textContent = `~${formatMb(topSum)}`;
}

function render(nextData) {
  data = nextData;
  const { stats } = data;

  ui.statTotal.textContent = String(stats.total);
  ui.statAwake.textContent = String(stats.awake);
  ui.statFrozen.textContent = String(stats.frozen);
  ui.statDuplicates.textContent = String(stats.duplicateTabs);
  ui.statDuplicates.title = stats.duplicates
    ? `${stats.duplicates} duplicated URL${stats.duplicates === 1 ? '' : 's'} in this window`
    : 'No duplicate URLs in this window';

  ui.ramUsed.textContent = formatMb(stats.ramUsedMB);

  const tracked = stats.ramUsedMB + stats.ramSavedMB;
  const share = tracked > 0 ? Math.round((stats.ramUsedMB / tracked) * 100) : 0;
  ui.ramFill.style.width = `${tracked > 0 ? Math.max(2, share) : 0}%`;
  ui.ramMeter.setAttribute(
    'aria-label',
    `Estimated memory: ${formatMb(stats.ramUsedMB)} in use and ${formatMb(
      stats.ramSavedMB
    )} reclaimed by frozen tabs.`
  );

  if (stats.total === 0) {
    ui.ramNote.textContent = 'No tabs in this window.';
  } else {
    ui.ramNote.textContent = `${stats.awake} awake · ${formatMb(stats.ramUsedMB)} active · ${formatMb(
      stats.ramSavedMB
    )} frozen`;
  }

  renderHeavy();
}

async function refresh() {
  const tabs = await chrome.tabs.query({ currentWindow: true });
  windowId = tabs.length > 0 && typeof tabs[0].windowId === 'number' ? tabs[0].windowId : null;
  render(analyzeTabs(tabs));
}

function scheduleRefresh() {
  if (busy) return;
  clearTimeout(refreshTimer);
  refreshTimer = setTimeout(() => {
    refresh().catch(() => {
      /* popup is closing */
    });
  }, 180);
}

/* -------------------------------- actions ------------------------------ */

async function runGroup() {
  if (busy) return;
  setBusy(true);
  setStatus('Grouping same-domain tabs…', 'busy');

  try {
    const result = await groupTabsByDomain(windowId === null ? {} : { windowId });
    if (result.tabsGrouped === 0) {
      setStatus(
        `Nothing to group — no domain has 2+ tabs. ${formatDuration(result.durationMs)}`,
        'ok'
      );
    } else {
      const skipped = result.failures > 0 ? ` · ${result.failures} skipped` : '';
      setStatus(
        `Grouped ${result.tabsGrouped} tab${result.tabsGrouped === 1 ? '' : 's'} into ${
          result.groups
        } group${result.groups === 1 ? '' : 's'} in ${formatDuration(result.durationMs)}${skipped}`,
        'ok'
      );
    }
    await refresh();
  } catch (error) {
    setStatus(`Grouping failed: ${errorText(error)}`, 'error');
  } finally {
    setBusy(false);
  }
}

async function runFreeze() {
  if (busy) return;
  setBusy(true);
  setStatus('Freezing idle tabs…', 'busy');

  try {
    const result = await freezeIdleTabs(windowId === null ? {} : { windowId });
    if (result.candidates === 0) {
      setStatus('No idle tabs to freeze — all clear.', 'ok');
    } else if (result.frozen === 0) {
      setStatus(
        `Chrome kept ${result.candidates} tab${result.candidates === 1 ? '' : 's'} awake · ${formatDuration(
          result.durationMs
        )}`,
        'warn'
      );
    } else {
      const partial = result.candidates > result.frozen;
      setStatus(
        `Froze ${result.frozen}${partial ? ` of ${result.candidates}` : ''} tab${
          result.frozen === 1 ? '' : 's'
        } · ~${formatMb(result.freedMB)} freed in ${formatDuration(result.durationMs)}`,
        partial ? 'warn' : 'ok'
      );
    }
    await refresh();
  } catch (error) {
    setStatus(`Freeze failed: ${errorText(error)}`, 'error');
  } finally {
    setBusy(false);
  }
}

async function runDashboard() {
  if (busy) return;
  setBusy(true);
  setStatus('Opening dashboard…', 'busy');

  try {
    const result = await openDashboard();
    setStatus(
      result.focused ? 'Dashboard focused — you are all set.' : 'Dashboard opened in a new tab.',
      'ok'
    );
  } catch (error) {
    setStatus(`Could not open the dashboard: ${errorText(error)}`, 'error');
    setBusy(false);
  }
}

/* --------------------------------- init -------------------------------- */

function wireEvents() {
  ui.btnGroup.addEventListener('click', runGroup);
  ui.btnFreeze.addEventListener('click', runFreeze);
  ui.btnDashboard.addEventListener('click', runDashboard);

  const tabEvents = [
    chrome.tabs.onCreated,
    chrome.tabs.onRemoved,
    chrome.tabs.onUpdated,
    chrome.tabs.onActivated,
    chrome.tabs.onMoved,
    chrome.tabs.onAttached,
    chrome.tabs.onDetached,
  ];
  for (const event of tabEvents) {
    if (event && typeof event.addListener === 'function') event.addListener(scheduleRefresh);
  }
}

async function init() {
  wireEvents();
  try {
    await refresh();
    setStatus('Ready — everything runs locally.', 'muted');
    setBusy(false);
  } catch (error) {
    setStatus(`Could not read tabs: ${errorText(error)}`, 'error');
  }
}

init();
