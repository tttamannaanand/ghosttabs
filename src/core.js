// Pure logic for Ghost Tabs: no chrome.* calls, so it can be tested with node.

export const DEFAULTS = {
  fadeAfter: 30, // minutes without a look before a tab starts to fade
  ghostAfter: 180, // minutes before it becomes a ghost
  mode: "close", // "close" saves and closes the tab; "sleep" just discards it to free memory
  paused: false,
  allow: [], // sites that never fade
};

// Rough memory a background tab holds. Real numbers vary a lot by site, so the
// graveyard always labels this as an estimate.
export const MB_PER_TAB = 90;

export const PREFIX = ["", "· ", "◌ ", "◌◌ "];

/** 0 = fresh, 1-3 = fading, 4 = ghost. */
export function stage(idleMin, s) {
  if (idleMin < s.fadeAfter) return 0;
  const span = Math.max(1, s.ghostAfter - s.fadeAfter);
  const p = (idleMin - s.fadeAfter) / span;
  if (p >= 1) return 4;
  return 1 + Math.min(2, Math.floor(p * 3));
}

/** Opacity of the favicon at each fading stage. */
export function opacity(st) {
  return [1, 0.7, 0.45, 0.25, 0.1][st] ?? 1;
}

/** The site a web page belongs to, or "" for anything that isn't a web page (chrome://, file://, about:). */
export function hostOf(url) {
  try {
    const u = new URL(url);
    if (u.protocol !== "http:" && u.protocol !== "https:") return "";
    return u.hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

/** Why a tab should never fade, or null if it can. */
export function protection(tab, s, protectedIds = [], ownOrigin = "") {
  if (tab.active) return "you're looking at it";
  if (tab.pinned) return "pinned";
  if (tab.audible) return "playing sound";
  if (protectedIds.includes(tab.id)) return "protected";
  const url = tab.url || tab.pendingUrl || "";
  if (!url || url.startsWith(ownOrigin) && ownOrigin) return "Ghost Tabs";
  if (url === "chrome://newtab/" || url === "about:blank") return null;
  const host = hostOf(url);
  if (host && s.allow.some((a) => host === a || host.endsWith("." + a))) return "always kept";
  return null;
}

/** Minutes until the next stage, for the popup. */
export function untilNext(idleMin, s) {
  const st = stage(idleMin, s);
  if (st === 0) return { stage: 0, label: "fades", min: s.fadeAfter - idleMin };
  if (st < 4) return { stage: st, label: "ghosts", min: s.ghostAfter - idleMin };
  return { stage: 4, label: "ghost", min: 0 };
}

export function human(min) {
  min = Math.max(0, Math.round(min));
  if (min < 1) return "now";
  if (min < 60) return `${min}m`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  if (h < 24) return m ? `${h}h ${m}m` : `${h}h`;
  const d = Math.floor(h / 24);
  return `${d}d`;
}

export function ago(ms, now = Date.now()) {
  const min = (now - ms) / 60000;
  return min < 1 ? "just now" : `${human(min)} ago`;
}

/** Record a ghost, and count how many times this page has been ghosted. */
export function makeGhost(tab, idleMin, now, counts) {
  const url = tab.url || tab.pendingUrl || "";
  const c = counts[url] || { visits: 0, ghosted: 0 };
  c.ghosted += 1;
  counts[url] = c;
  return {
    id: `${now}-${tab.id}-${Math.random().toString(36).slice(2, 7)}`,
    url,
    title: stripPrefix(tab.title || url),
    host: hostOf(url),
    ghostedAt: now,
    idleMin: Math.round(idleMin),
  };
}

export function stripPrefix(title) {
  return String(title).replace(/^(◌◌ |◌ |· )/, "");
}

const startOfDay = (t) => {
  const d = new Date(t);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
};

/** Everything the graveyard header shows. */
export function stats(ghosts, counts, now = Date.now()) {
  const today = ghosts.filter((g) => g.ghostedAt >= startOfDay(now)).length;
  const byHost = {};
  for (const g of ghosts) if (g.host) byHost[g.host] = (byHost[g.host] || 0) + 1;
  const top = Object.entries(byHost).sort((a, b) => b[1] - a[1])[0];
  const grief = Object.entries(counts)
    .filter(([, c]) => c.ghosted >= 2)
    .map(([url, c]) => {
      const g = ghosts.find((x) => x.url === url);
      return { url, title: g?.title || hostOf(url) || url, host: hostOf(url), visits: c.visits, ghosted: c.ghosted };
    })
    .sort((a, b) => b.ghosted - a.ghosted || b.visits - a.visits)
    .slice(0, 5);
  return {
    total: ghosts.length,
    today,
    mbFreed: ghosts.length * MB_PER_TAB,
    mostHaunted: top && top[1] >= 2 ? { host: top[0], count: top[1] } : null,
    grief,
  };
}

export function griefLine(g) {
  const base = g.visits > g.ghosted ? `Opened ${g.visits} times, ghosted ${g.ghosted}.` : `Ghosted ${g.ghosted} times.`;
  return g.ghosted >= 3 ? `${base} Maybe it's time to let go.` : base;
}

export function formatMB(mb) {
  return mb >= 1024 ? `${(mb / 1024).toFixed(1)} GB` : `${mb} MB`;
}

/** Group ghosts into Today / Yesterday / dates, newest first. */
export function groupByDay(ghosts, now = Date.now()) {
  const t0 = startOfDay(now);
  // Step back one calendar day rather than 24h: around DST changes a day is 23 or 25 hours long.
  const y = new Date(t0);
  y.setDate(y.getDate() - 1);
  const t1 = y.getTime();
  const groups = new Map();
  for (const g of [...ghosts].sort((a, b) => b.ghostedAt - a.ghostedAt)) {
    const d = startOfDay(g.ghostedAt);
    const label = d === t0 ? "Today" : d === t1 ? "Yesterday" : new Date(d).toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "short" });
    if (!groups.has(label)) groups.set(label, []);
    groups.get(label).push(g);
  }
  return [...groups.entries()];
}
