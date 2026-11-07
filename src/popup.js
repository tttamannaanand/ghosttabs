import { hostOf, human, protection, stage, stripPrefix, untilNext } from "./core.js";
import { esc, faviconURL, ghostSVG, send } from "./ghost.js";

const $ = (s) => document.querySelector(s);
const OWN = chrome.runtime.getURL("");
let state;

$("#logo").innerHTML = ghostSVG(34);

const SHIELD = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>`;
const GHOST = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 21V10a7 7 0 0 1 14 0v11l-2.5-2-2.3 2-2.2-2-2.2 2-2.3-2z"/><circle cx="9.5" cy="10" r=".8" fill="currentColor"/><circle cx="14.5" cy="10" r=".8" fill="currentColor"/></svg>`;

async function load() {
  state = await send({ type: "state" });
  const tabs = await chrome.tabs.query({ currentWindow: true });
  const s = state.settings;
  const now = Date.now();
  let fading = 0;
  const rows = tabs.map((t) => {
    const idle = (now - (state.seen[t.id] ?? t.lastAccessed ?? now)) / 60000;
    const why = protection(t, s, state.protectedIds, OWN);
    const st = why ? 0 : stage(idle, s);
    if (st > 0) fading++;
    return { t, idle, why, st };
  });
  rows.sort((a, b) => b.st - a.st || b.idle - a.idle);

  const start = new Date();
  start.setHours(0, 0, 0, 0);
  const today = state.ghosts.filter((g) => g.ghostedAt >= start.getTime()).length;
  $("#summary").textContent = `${tabs.length} tabs here · ${fading} fading · ${today} ghost${today === 1 ? "" : "s"} today`;
  $("#graveyard").textContent = `Graveyard${state.ghosts.length ? ` (${state.ghosts.length})` : ""}`;
  $("#paused").hidden = !s.paused;
  $("#ghostFaded").disabled = fading === 0;
  $("#ghostFaded").textContent = fading ? `👻 Ghost ${fading} fading tab${fading === 1 ? "" : "s"}` : "👻 Nothing fading yet";

  $("#tabs").innerHTML = rows
    .map(({ t, idle, why, st }) => {
      const n = untilNext(idle, s);
      const status = why
        ? `${SHIELD.replace('width="16" height="16"', 'width="11" height="11"')} ${esc(why)}`
        : st === 0
          ? `fades in ${human(n.min)}`
          : `<span class="meter">${[1, 2, 3].map((k) => `<i class="${k <= st ? "on" : ""}"></i>`).join("")}</span> fading · ghost in ${human(n.min)}`;
      const icon = t.url?.startsWith("http") ? faviconURL(t.url) : t.favIconUrl || faviconURL(t.url || "");
      const prot = state.protectedIds.includes(t.id);
      return `<li class="st${st} ${why ? "safe" : ""}" data-id="${t.id}">
        <img class="fav" src="${esc(icon)}" alt="">
        <div class="name"><div class="t" title="${esc(t.url)}">${esc(stripPrefix(t.title || hostOf(t.url) || "New tab"))}</div><div class="s">${status}</div></div>
        <button class="icon-btn" data-act="protect" aria-pressed="${prot}" title="${prot ? "Stop protecting" : "Protect this tab"}">${SHIELD}</button>
        <button class="icon-btn" data-act="ghost" title="Ghost it now" ${t.active || t.pinned ? "disabled" : ""}>${GHOST}</button>
      </li>`;
    })
    .join("");

  $("#fadeAfter").value = String(s.fadeAfter);
  $("#ghostAfter").value = String(s.ghostAfter);
  $("#mode").value = s.mode;
  $("#pause").textContent = s.paused ? "▶ Resume" : "⏸ Pause fading";
  $("#allowList").textContent = s.allow.length ? `Always kept: ${s.allow.join(", ")}` : "";
}

$("#tabs").addEventListener("click", async (e) => {
  const btn = e.target.closest("button[data-act]");
  if (!btn) return;
  const li = btn.closest("li");
  const id = Number(li.dataset.id);
  if (btn.dataset.act === "ghost") {
    li.classList.add("leaving");
    await send({ type: "ghostNow", tabIds: [id] });
    setTimeout(load, 300);
  } else {
    await send({ type: "protect", tabId: id });
    load();
  }
});

$("#ghostFaded").addEventListener("click", async () => {
  document.querySelectorAll(".tabs li.st1, .tabs li.st2, .tabs li.st3").forEach((li) => li.classList.add("leaving"));
  await send({ type: "ghostAllFaded" });
  setTimeout(load, 350);
});

$("#graveyard").addEventListener("click", () => {
  chrome.tabs.create({ url: chrome.runtime.getURL("src/graveyard.html") });
  window.close();
});

const save = async (patch) => {
  await send({ type: "settings", patch });
  await send({ type: "tick" });
  load();
};
$("#fadeAfter").addEventListener("change", (e) => {
  const fade = Number(e.target.value);
  save({ fadeAfter: fade, ghostAfter: Math.max(Number($("#ghostAfter").value), fade + 30) });
});
$("#ghostAfter").addEventListener("change", (e) => {
  const g = Number(e.target.value);
  save({ ghostAfter: g, fadeAfter: Math.min(Number($("#fadeAfter").value), g - 30) });
});
$("#mode").addEventListener("change", (e) => save({ mode: e.target.value }));
$("#pause").addEventListener("click", () => save({ paused: !state.settings.paused }));
$("#allow").addEventListener("click", async () => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const host = hostOf(tab?.url || "");
  if (!host) return;
  const allow = state.settings.allow.includes(host) ? state.settings.allow.filter((h) => h !== host) : [...state.settings.allow, host];
  save({ allow });
});

load();
