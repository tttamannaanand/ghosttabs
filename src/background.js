// Ghost Tabs background worker.
//
// Every minute it checks how long each tab has gone unlooked-at. Tabs fade in three
// steps (greyer, more transparent favicon and a small title marker), then become ghosts:
// saved to the graveyard and closed (or, in sleep mode, discarded to free memory).
// Looking at a tab brings it straight back to full colour.

import { DEFAULTS, PREFIX, makeGhost, opacity, protection, stage } from "./core.js";

const OWN = chrome.runtime.getURL("");
const MAX_GHOSTS = 3000;

// ---------- storage helpers ----------

async function settings() {
  const { settings: s } = await chrome.storage.local.get("settings");
  return { ...DEFAULTS, ...(s || {}) };
}

async function session() {
  const { seen = {}, stages = {}, protectedIds = [] } = await chrome.storage.session.get(["seen", "stages", "protectedIds"]);
  return { seen, stages, protectedIds };
}

async function saveSession(patch) {
  await chrome.storage.session.set(patch);
}

async function local() {
  const { ghosts = [], counts = {} } = await chrome.storage.local.get(["ghosts", "counts"]);
  return { ghosts, counts };
}

// ---------- remembering when tabs were last seen ----------

async function markSeen(tabIds) {
  const { seen } = await session();
  const now = Date.now();
  for (const id of tabIds) seen[id] = now;
  await saveSession({ seen });
}

chrome.tabs.onActivated.addListener(async ({ tabId, windowId }) => {
  // the tab we just left was seen right up to now, too
  const { activeByWindow = {} } = await chrome.storage.session.get("activeByWindow");
  const prev = activeByWindow[windowId];
  activeByWindow[windowId] = tabId;
  await chrome.storage.session.set({ activeByWindow });
  await markSeen(prev && prev !== tabId ? [tabId, prev] : [tabId]);
  await revive(tabId);
});

chrome.tabs.onCreated.addListener((tab) => markSeen([tab.id]));

chrome.tabs.onRemoved.addListener(async (tabId) => {
  const { seen, stages, protectedIds } = await session();
  delete seen[tabId];
  delete stages[tabId];
  await saveSession({ seen, stages, protectedIds: protectedIds.filter((id) => id !== tabId) });
});

chrome.tabs.onUpdated.addListener(async (tabId, info, tab) => {
  if (info.status !== "complete" || !tab.url?.startsWith("http")) return;
  const { counts } = await local();
  const c = counts[tab.url] || { visits: 0, ghosted: 0 };
  c.visits += 1;
  counts[tab.url] = c;
  await chrome.storage.local.set({ counts });
  // a reloaded page has lost its fading; repaint it if it's still fading
  const { stages } = await session();
  if (stages[tabId] > 0 && !tab.active) await paint(tab, stages[tabId]);
});

// ---------- fading ----------

function toBase64(buf) {
  let s = "";
  const bytes = new Uint8Array(buf);
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

async function fadedIcon(pageUrl, st) {
  try {
    const res = await fetch(chrome.runtime.getURL(`/_favicon/?pageUrl=${encodeURIComponent(pageUrl)}&size=32`));
    const bmp = await createImageBitmap(await res.blob());
    const c = new OffscreenCanvas(32, 32);
    const ctx = c.getContext("2d");
    ctx.filter = `grayscale(${Math.min(1, st / 2)})`;
    ctx.globalAlpha = opacity(st);
    ctx.drawImage(bmp, 0, 0, 32, 32);
    const blob = await c.convertToBlob({ type: "image/png" });
    return `data:image/png;base64,${toBase64(await blob.arrayBuffer())}`;
  } catch {
    return null;
  }
}

async function paint(tab, st) {
  if (!tab.url?.startsWith("http")) return;
  const icon = await fadedIcon(tab.url, st);
  try {
    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      args: [icon, PREFIX[st] || ""],
      func: (iconUrl, prefix) => {
        const g = (window.__ghostTabs ||= {
          title: document.title.replace(/^(◌◌ |◌ |· )/, ""),
          icons: [...document.querySelectorAll("link[rel~='icon']")].map((l) => ({ el: l, href: l.href })),
        });
        document.title = prefix + document.title.replace(/^(◌◌ |◌ |· )/, "");
        if (iconUrl) {
          for (const { el } of g.icons) el.remove();
          let link = document.querySelector("link[data-ghost-tabs]");
          if (!link) {
            link = document.createElement("link");
            link.rel = "icon";
            link.dataset.ghostTabs = "";
            document.head.appendChild(link);
          }
          link.href = iconUrl;
        }
      },
    });
  } catch {
    // pages Chrome won't let extensions touch (the Web Store, other extensions) just skip fading
  }
}

async function revive(tabId) {
  const { stages } = await session();
  if (!stages[tabId]) return;
  delete stages[tabId];
  await saveSession({ stages });
  try {
    await chrome.scripting.executeScript({
      target: { tabId },
      func: () => {
        const g = window.__ghostTabs;
        if (!g) return;
        document.title = document.title.replace(/^(◌◌ |◌ |· )/, "");
        document.querySelector("link[data-ghost-tabs]")?.remove();
        for (const { el } of g.icons) document.head.appendChild(el);
        delete window.__ghostTabs;
      },
    });
  } catch {
    // nothing to undo
  }
}

// ---------- ghosting ----------

async function ghost(tabs, why = "idle") {
  if (!tabs.length) return 0;
  const s = await settings();
  const { seen } = await session();
  const { ghosts, counts } = await local();
  const now = Date.now();
  for (const tab of tabs) {
    const idle = (now - (seen[tab.id] || tab.lastAccessed || now)) / 60000;
    if (s.mode === "close" || why === "manual") ghosts.push({ ...makeGhost(tab, idle, now, counts), why });
  }
  await chrome.storage.local.set({ ghosts: ghosts.slice(-MAX_GHOSTS), counts });
  const ids = tabs.map((t) => t.id);
  if (s.mode === "sleep" && why !== "manual") {
    for (const id of ids) await chrome.tabs.discard(id).catch(() => {});
  } else {
    await chrome.tabs.remove(ids).catch(() => {});
  }
  await badge();
  return ids.length;
}

async function badge() {
  const { ghosts } = await local();
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  const n = ghosts.filter((g) => g.ghostedAt >= start.getTime()).length;
  await chrome.action.setBadgeBackgroundColor({ color: "#7c5cff" });
  await chrome.action.setBadgeTextColor?.({ color: "#ffffff" });
  await chrome.action.setBadgeText({ text: n ? String(n) : "" });
}

// ---------- the minute-by-minute check ----------

async function tick() {
  const s = await settings();
  if (s.paused) return;
  const { seen, stages, protectedIds } = await session();
  const tabs = await chrome.tabs.query({});
  const now = Date.now();
  const toGhost = [];
  for (const tab of tabs) {
    if (!(tab.id in seen)) seen[tab.id] = tab.lastAccessed || now;
    if (tab.active) seen[tab.id] = now;
    if (protection(tab, s, protectedIds, OWN)) {
      if (stages[tab.id]) await revive(tab.id);
      continue;
    }
    if (s.mode === "sleep" && tab.discarded) continue;
    const st = stage((now - seen[tab.id]) / 60000, s);
    if (st === 4) toGhost.push(tab);
    else if (st !== (stages[tab.id] || 0)) {
      stages[tab.id] = st;
      await paint(tab, st);
    }
  }
  await saveSession({ seen, stages });
  await ghost(toGhost);
}

chrome.alarms.onAlarm.addListener((a) => a.name === "tick" && tick());

async function start() {
  await chrome.alarms.create("tick", { periodInMinutes: 1 });
  const tabs = await chrome.tabs.query({});
  const { seen } = await session();
  for (const t of tabs) if (!(t.id in seen)) seen[t.id] = t.active ? Date.now() : t.lastAccessed || Date.now();
  await saveSession({ seen });
  await badge();
}

chrome.runtime.onInstalled.addListener(async ({ reason }) => {
  const { settings: s } = await chrome.storage.local.get("settings");
  if (!s) await chrome.storage.local.set({ settings: DEFAULTS });
  await start();
  if (reason === "install") chrome.tabs.create({ url: "src/graveyard.html?welcome=1" });
});
chrome.runtime.onStartup.addListener(start);

chrome.commands.onCommand.addListener(async (cmd) => {
  if (cmd !== "ghost-tab") return;
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  if (tab && !tab.pinned && !tab.url?.startsWith(OWN)) await ghost([tab], "manual");
});

// ---------- messages from the popup and the graveyard ----------

chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
  (async () => {
    switch (msg.type) {
      case "state": {
        const s = await settings();
        const { seen, stages, protectedIds } = await session();
        reply({ settings: s, seen, stages, protectedIds, ...(await local()) });
        break;
      }
      case "ghostNow": {
        const tabs = await Promise.all(msg.tabIds.map((id) => chrome.tabs.get(id).catch(() => null)));
        reply({ n: await ghost(tabs.filter(Boolean), "manual") });
        break;
      }
      case "ghostAllFaded": {
        const { stages } = await session();
        const tabs = await chrome.tabs.query({});
        reply({ n: await ghost(tabs.filter((t) => stages[t.id] > 0 && !t.active), "manual") });
        break;
      }
      case "protect": {
        const { protectedIds } = await session();
        const on = !protectedIds.includes(msg.tabId);
        await saveSession({ protectedIds: on ? [...protectedIds, msg.tabId] : protectedIds.filter((x) => x !== msg.tabId) });
        if (on) await revive(msg.tabId);
        reply({ on });
        break;
      }
      case "restore": {
        const { ghosts } = await local();
        const pick = ghosts.filter((g) => msg.ids.includes(g.id));
        for (const g of pick) await chrome.tabs.create({ url: g.url, active: msg.focus === true && pick.length === 1 });
        await chrome.storage.local.set({ ghosts: ghosts.filter((g) => !msg.ids.includes(g.id)) });
        await badge();
        reply({ n: pick.length });
        break;
      }
      case "forget": {
        const { ghosts } = await local();
        await chrome.storage.local.set({ ghosts: ghosts.filter((g) => !msg.ids.includes(g.id)) });
        await badge();
        reply({ ok: true });
        break;
      }
      case "settings": {
        const s = { ...(await settings()), ...msg.patch };
        await chrome.storage.local.set({ settings: s });
        if (s.paused) {
          const { stages } = await session();
          for (const id of Object.keys(stages)) await revive(Number(id));
        }
        reply({ settings: s });
        break;
      }
      case "tick":
        await tick();
        reply({ ok: true });
        break;
      default:
        reply({});
    }
  })();
  return true;
});
