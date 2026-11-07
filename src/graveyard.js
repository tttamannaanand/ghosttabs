import { ago, formatMB, griefLine, groupByDay, human, stats } from "./core.js";
import { esc, faviconURL, ghostSVG, send } from "./ghost.js";

const $ = (s) => document.querySelector(s);
let ghosts = [];
let counts = {};

$("#bigGhost").innerHTML = ghostSVG(72);
$("#emptyGhost").innerHTML = ghostSVG(56);
if (new URLSearchParams(location.search).has("welcome")) $("#welcome").hidden = false;

function toast(text, undo) {
  const t = $("#toast");
  t.innerHTML = esc(text) + (undo ? ' <button id="undo">Undo</button>' : "");
  t.hidden = false;
  if (undo) $("#undo").onclick = () => { undo(); t.hidden = true; };
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => (t.hidden = true), 4000);
}

function render() {
  const q = $("#search").value.trim().toLowerCase();
  const st = stats(ghosts, counts);
  $("#stats").innerHTML = [
    [st.total, "tabs laid to rest"],
    [st.today, "ghosted today"],
    [`≈ ${formatMB(st.mbFreed)}`, "memory freed (rough estimate)"],
    [st.mostHaunted ? esc(st.mostHaunted.host) : "–", st.mostHaunted ? `most haunted · ${st.mostHaunted.count} ghosts` : "most haunted site"],
  ]
    .map(([v, k]) => `<div class="stat"><div class="v" title="${typeof v === "string" ? v : ""}">${v}</div><div class="k">${k}</div></div>`)
    .join("");

  $("#grief").hidden = !st.grief.length;
  $("#griefList").innerHTML = st.grief
    .map(
      (g) => `<li><img class="fav" src="${esc(faviconURL(g.url))}" alt=""><div class="what"><div class="t">${esc(g.title)}</div><div class="line">${esc(griefLine(g))}</div></div>
      <button class="btn" data-open="${esc(g.url)}">Read it now</button></li>`,
    )
    .join("");

  const shown = q ? ghosts.filter((g) => `${g.title} ${g.host} ${g.url}`.toLowerCase().includes(q)) : ghosts;
  const groups = groupByDay(shown);
  $("#empty").hidden = ghosts.length > 0;
  $("#restoreToday").disabled = !st.today;
  $("#groups").innerHTML = groups
    .map(
      ([label, list]) => `<div class="day"><span>${esc(label)} · ${list.length}</span><button class="link" data-restore-group="${esc(list.map((g) => g.id).join(","))}">Restore all</button></div>
      <ul class="rows">${list
        .map(
          (g) => `<li data-id="${esc(g.id)}">
          <img class="fav" src="${esc(faviconURL(g.url))}" alt="">
          <div class="what">
            <button class="t" data-act="open" title="${esc(g.url)}">${esc(g.title)}</button>
            <div class="m">${esc(g.host || g.url)} · ghosted ${ago(g.ghostedAt)}${g.why === "manual" ? " by you" : ` after ${human(g.idleMin)} unseen`}</div>
          </div>
          <div class="acts">
            <button class="btn" data-act="restore">Restore</button>
            <button class="icon-btn" data-act="forget" title="Forget forever" aria-label="Forget">✕</button>
          </div></li>`,
        )
        .join("")}</ul>`,
    )
    .join("");
  if (q && !shown.length && ghosts.length) $("#groups").innerHTML = `<p class="muted">No ghosts match “${esc(q)}”.</p>`;
}

async function load() {
  const s = await send({ type: "state" });
  ghosts = s.ghosts;
  counts = s.counts;
  render();
}

async function restore(ids, rows = []) {
  rows.forEach((r) => r.classList.add("rising"));
  await new Promise((r) => setTimeout(r, rows.length ? 420 : 0));
  const { n } = await send({ type: "restore", ids, focus: false });
  toast(`${n} ghost${n === 1 ? "" : "s"} brought back to life`);
  load();
}

$("#groups").addEventListener("click", async (e) => {
  const groupBtn = e.target.closest("[data-restore-group]");
  if (groupBtn) {
    const ids = groupBtn.dataset.restoreGroup.split(",");
    return restore(ids, [...groupBtn.parentElement.nextElementSibling.children]);
  }
  const btn = e.target.closest("[data-act]");
  if (!btn) return;
  const li = btn.closest("li");
  const id = li.dataset.id;
  if (btn.dataset.act === "restore" || btn.dataset.act === "open") return restore([id], [li]);
  if (btn.dataset.act === "forget") {
    const g = ghosts.find((x) => x.id === id);
    await send({ type: "forget", ids: [id] });
    li.classList.add("rising");
    setTimeout(load, 300);
    toast("Forgotten", async () => {
      const { ghosts: all } = await chrome.storage.local.get("ghosts");
      await chrome.storage.local.set({ ghosts: [...all, g] });
      load();
    });
  }
});

$("#griefList").addEventListener("click", (e) => {
  const b = e.target.closest("[data-open]");
  if (b) chrome.tabs.create({ url: b.dataset.open });
});

$("#restoreToday").addEventListener("click", () => {
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  restore(ghosts.filter((g) => g.ghostedAt >= start.getTime()).map((g) => g.id));
});

$("#search").addEventListener("input", render);
chrome.storage.onChanged.addListener((c) => c.ghosts && load());
load();
