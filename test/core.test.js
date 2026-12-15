import assert from "node:assert/strict";
import test from "node:test";

import { DEFAULTS, groupByDay, hostOf, human, makeGhost, protection, stage, stats, stripPrefix, untilNext } from "../src/core.js";

const s = { ...DEFAULTS, fadeAfter: 30, ghostAfter: 120 };

test("a tab fades in three steps, then becomes a ghost", () => {
  assert.equal(stage(0, s), 0);
  assert.equal(stage(29, s), 0);
  assert.equal(stage(30, s), 1);
  assert.equal(stage(61, s), 2);
  assert.equal(stage(91, s), 3);
  assert.equal(stage(120, s), 4);
  assert.equal(stage(9999, s), 4);
});

test("stages never go backwards as time passes", () => {
  let prev = 0;
  for (let m = 0; m < 300; m += 0.5) {
    const st = stage(m, s);
    assert.ok(st >= prev);
    prev = st;
  }
});

test("active, pinned, noisy, protected and allowed tabs never fade", () => {
  const base = { id: 1, url: "https://news.ycombinator.com/item?id=1" };
  assert.equal(protection(base, s), null);
  assert.ok(protection({ ...base, active: true }, s));
  assert.ok(protection({ ...base, pinned: true }, s));
  assert.ok(protection({ ...base, audible: true }, s));
  assert.ok(protection(base, s, [1]));
  assert.ok(protection(base, { ...s, allow: ["ycombinator.com"] }));
  assert.equal(protection(base, { ...s, allow: ["combinator.com"] }), null, "allow list matches whole domains only");
  assert.ok(protection({ id: 2, url: "chrome-extension://abc/graveyard.html" }, s, [], "chrome-extension://abc/"));
});

test("ghosting the same page again counts up", () => {
  const counts = {};
  const tab = { id: 3, url: "https://example.com/a", title: "◌ Example" };
  const g = makeGhost(tab, 130.4, 1000, counts);
  makeGhost(tab, 200, 2000, counts);
  assert.equal(g.title, "Example", "the fading marker is removed from the saved title");
  assert.equal(g.host, "example.com");
  assert.equal(g.idleMin, 130);
  assert.equal(counts["https://example.com/a"].ghosted, 2);
});

test("stats find the most haunted site and repeat ghosts", () => {
  const now = new Date(2026, 10, 7, 15).getTime();
  const ghosts = [
    { url: "https://a.com/1", host: "a.com", title: "A1", ghostedAt: now - 1000 },
    { url: "https://a.com/2", host: "a.com", title: "A2", ghostedAt: now - 2000 },
    { url: "https://b.com/", host: "b.com", title: "B", ghostedAt: now - 3 * 86400000 },
  ];
  const counts = { "https://a.com/1": { visits: 9, ghosted: 4 }, "https://b.com/": { visits: 1, ghosted: 1 } };
  const st = stats(ghosts, counts, now);
  assert.equal(st.total, 3);
  assert.equal(st.today, 2);
  assert.deepEqual(st.mostHaunted, { host: "a.com", count: 2 });
  assert.equal(st.grief.length, 1);
  assert.equal(st.grief[0].visits, 9);
  assert.equal(st.mbFreed, 270);
});

test("graveyard groups by day, newest first", () => {
  const now = new Date(2026, 10, 7, 15).getTime();
  const groups = groupByDay([{ ghostedAt: now - 86400000 }, { ghostedAt: now - 60000 }], now);
  assert.deepEqual(groups.map(([label]) => label), ["Today", "Yesterday"]);
});

test("countdowns and labels", () => {
  assert.deepEqual(untilNext(10, s), { stage: 0, label: "fades", min: 20 });
  assert.equal(untilNext(50, s).label, "ghosts");
  assert.equal(human(0.4), "now");
  assert.equal(human(75), "1h 15m");
  assert.equal(human(60 * 50), "2d");
  assert.equal(stripPrefix("◌◌ Title"), "Title");
});

test("yesterday is still 'Yesterday' the day after a clock change", () => {
  const tz = process.env.TZ;
  process.env.TZ = "America/New_York";
  try {
    // Clocks went forward on 8 Mar 2026 and back on 1 Nov 2026 in New York.
    for (const [y, m, d] of [[2026, 2, 9], [2026, 10, 2]]) {
      const now = new Date(y, m, d, 12).getTime();
      const groups = groupByDay([{ ghostedAt: new Date(y, m, d - 1, 12).getTime() }], now);
      assert.deepEqual(groups.map(([label]) => label), ["Yesterday"]);
    }
  } finally {
    if (tz === undefined) delete process.env.TZ;
    else process.env.TZ = tz;
  }
});

test("only web pages have a host", () => {
  assert.equal(hostOf("https://www.example.com/a"), "example.com");
  assert.equal(hostOf("http://localhost:3000/"), "localhost");
  assert.equal(hostOf("chrome://newtab/"), "");
  assert.equal(hostOf("chrome://extensions/"), "");
  assert.equal(hostOf("file:///Users/me/notes.html"), "");
  assert.equal(hostOf("not a url"), "");
});

test("idle new tabs are never the most haunted site", () => {
  const now = new Date(2026, 11, 15, 15).getTime();
  const counts = {};
  const ghosts = [1, 2, 3].map((id) => makeGhost({ id, url: "chrome://newtab/", title: "New Tab" }, 200, now - id, counts));
  ghosts.push(makeGhost({ id: 9, url: "https://a.com/", title: "A" }, 200, now, counts));
  assert.equal(ghosts[0].host, "");
  assert.equal(stats(ghosts, counts, now).mostHaunted, null);
});
