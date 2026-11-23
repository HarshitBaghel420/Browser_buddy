# TabPulse

**Tab health at a glance.** Group same-domain tabs, freeze idle ones, and see where your memory goes — instantly, locally, with zero dependencies.

- Manifest V3 extension, pure vanilla JS/HTML/CSS
- No build step, no npm, no network calls
- Permissions: `tabs` and `tabGroups` only
- No background service worker — everything runs while the popup or dashboard is open

---

## 1. Install (about a minute)

1. Keep this folder somewhere permanent (Chrome loads the extension directly from it).
   If you move or delete the folder later, the extension stops working.
2. Open Chrome and go to `chrome://extensions`.
3. Turn on **Developer mode** (top-right toggle).
4. Click **Load unpacked** and select this folder
   (the one containing `manifest.json`).
5. Optional: click the puzzle-piece icon in Chrome's toolbar, then the pin next to
   **TabPulse** so the icon stays visible.

> Works in Chrome and other Chromium-based browsers that support the `tabGroups` API
> (Edge, Brave, Opera). Reload the extension from `chrome://extensions` after editing
> any file.

### Optional setup check

Double-click **`Setup.cmd`**. It validates the manifest, icons and scripts, copies the
folder path to your clipboard, opens the folder in Explorer, and prints the install steps.

You can also run it from a terminal:

```powershell
powershell -ExecutionPolicy Bypass -File .\setup.ps1
```

---

## 2. Use the popup

Click the TabPulse icon in the toolbar. The popup covers the **current window**.

| Area | What it shows |
|---|---|
| **Open tabs** | Tabs in this window |
| **Active / Frozen** | Awake tabs vs. tabs Chrome has discarded from memory |
| **Duplicates** | Extra tabs sharing an exact URL |
| **Est. RAM in use** | Heuristic total for awake tabs (Chrome does not expose real per-tab RAM) |
| **Heaviest right now** | Top domains by estimated memory |

### Buttons

- **Group Same Tabs** — puts every site with 2+ awake, unpinned tabs into a colored
  Chrome tab group named after the domain. Largest groups are placed first, right after
  pinned tabs. Safe to click repeatedly: existing groups are reused, not duplicated.
  Reports how many tabs were grouped and how long it took.
- **Freeze Idle Tabs** — asks Chrome to discard idle, unpinned, non-audible tabs in this
  window. Frozen tabs stay in the tab strip and reload when you click them. Reports how
  many were frozen and the estimated RAM freed. Tabs that are loading, playing audio, or
  already frozen are skipped.
- **Open Memory & Tab Dashboard** — opens the full dashboard, or focuses it if it is
  already open (never creates duplicates).

The status line under the buttons reports the result of the last action.

---

## 3. Use the dashboard

Click **Open Memory & Tab Dashboard** in the popup, or reopen the extension's
`dashboard/dashboard.html` page from an existing tab. The dashboard covers **all windows**.

### Summary row

- **Total tabs**, **Active tabs**, **Frozen tabs** (with RAM reclaimed)
- **Est. RAM in use**, **Est. RAM saved**
- **Close All Duplicates `n`** — closes every extra copy of an exact URL, keeping one
  copy per URL. Pinned tabs are never closed; the active or most recently used copy wins.
- **Freeze All Idle** — the same freeze logic as the popup, across every window.

### Duplicate strip

When exact duplicates exist, a strip lists each duplicated URL and how many extra tabs
it has. Rows in the domain list show a `×n` badge next to affected titles.

### Finding and sorting tabs

- Type in the filter box to match titles, URLs, or domains.
- Press `/` anywhere to jump to the filter; `Esc` clears it.
- **Sort**: `Impact` (busiest/heaviest first), `Most tabs`, `Most saved` (freezable RAM),
  `Name`.

### Domain cards

Each site gets a card with its deterministic group color, tab count, frozen count, and
estimated memory. Click the header to collapse or expand it.

Per-tab action buttons (right side of each row):

| Icon | Action |
|---|---|
| Crosshair | **Focus** — switch to that tab and its window |
| Snowflake | **Freeze** — discard this tab to free memory |
| `×` | **Close** — close the tab (asks nothing; use the browser's undo if needed) |

The dashboard is live: it refreshes automatically when tabs are created, closed, moved,
activated, updated, or when tab groups change. Use the refresh button for a manual pass.

---

## 4. How decisions are made

**Grouping** requires 2 or more tabs that are awake, unpinned, fully loaded, and on
`http://`, `https://`, or `file://` pages. Internal pages (`chrome://`, the extensions
gallery, extension pages) are never grouped or frozen. Group colors come from a fixed
8-color palette derived from the domain name, so a site keeps the same color.

**Freezing** skips tabs that are active, pinned, audible, loading, already discarded,
marked non-discardable by Chrome, or not on a web/file page. A frozen tab is not closed —
Chrome unloads its page and reloads it on click. Chrome may discard idle tabs on its own
too, so the frozen count can exceed what you froze manually.

**Duplicates** are exact URL matches only, across `http`, `https`, and `file` pages.

---

## 5. About the memory numbers

Chrome does not expose per-tab memory usage to extensions. TabPulse uses a transparent
heuristic (a base cost per tab, adjusted for page state and audio) and labels the result
as **Est.** / `~`. Treat the numbers as relative guidance — useful for spotting heavy
domains and frozen-tab savings, not as a task-manager replacement. Use Chrome's own
**Shift+Esc** task manager when you need exact figures.

---

## 6. Privacy

- Only local `tabs` and `tabGroups` API access.
- No analytics, no remote requests, no servers, no storage of browsing data.
- Close the popup or dashboard tab and no TabPulse code is running.

---

## 7. Troubleshooting

| Symptom | Fix |
|---|---|
| Icon missing | Puzzle-piece menu → pin TabPulse |
| Popup says it cannot read tabs | Reload the extension at `chrome://extensions` |
| "Group Same Tabs" does nothing | You need 2+ awake, unpinned tabs from the same site; loading and internal tabs are skipped |
| "No idle tabs to freeze" | Every candidate is active, pinned, audible, loading, or already frozen |
| Stats look wrong after edits | Click the refresh button in the dashboard, or reopen the popup |
| Frozen tab won't stay frozen | Chrome may reload it when it becomes active or when a site requests resources |
| Extension disappeared after moving the folder | Load it again from its new location |

---

## 8. Files

```
manifest.json            MV3 manifest (permissions, popup, icons)
icons/
  icon16.png             toolbar icon
  icon48.png             extensions page icon
  icon128.png            store / install icon
utils/
  tabEngine.js           tab analysis, domain grouping, freeze, duplicates
popup/
  popup.html|css|js      320px popup UI and actions
dashboard/
  dashboard.html|css|js  full dashboard, filters, per-tab actions, live refresh
README.md                this guide
Setup.cmd                double-click setup check (Windows)
setup.ps1                file validation + folder shortcut
```

No build, install, or uninstall scripts are required: removing the extension from
`chrome://extensions` and deleting this folder is a complete uninstall.
