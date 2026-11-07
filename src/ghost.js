// The pixel ghost, drawn as crisp SVG squares. Shared by the popup and the graveyard.

const MAP = [
  "....####....",
  "..########..",
  ".##########.",
  ".##########.",
  "##..####..##",
  "##..####..##",
  "############",
  "#####..#####",
  "############",
  "############",
  "##.###.###.#",
  "#...#...#...",
];

export function ghostSVG(size = 48, { body = "#ece8ff", eyes = "#2a2140", blush = "#ff9fc4" } = {}) {
  const px = [];
  MAP.forEach((row, y) =>
    [...row].forEach((c, x) => {
      if (c === "#") {
        const eye = (y === 4 || y === 5) && (x === 2 || x === 3 || x === 8 || x === 9);
        px.push(`<rect x="${x}" y="${y}" width="1.02" height="1.02" fill="${body}"/>`);
        void eye;
      } else if ((y === 4 || y === 5) && (x === 2 || x === 3 || x === 8 || x === 9)) {
        px.push(`<rect x="${x}" y="${y}" width="1.02" height="1.02" fill="${eyes}"/>`);
      }
    }),
  );
  // a little mouth and blush
  px.push(`<rect x="5" y="7" width="2" height="1" fill="${eyes}"/>`);
  px.push(`<rect x="1" y="6" width="1" height="1" fill="${blush}"/><rect x="10" y="6" width="1" height="1" fill="${blush}"/>`);
  return `<svg viewBox="0 0 12 12" width="${size}" height="${size}" shape-rendering="crispEdges" aria-hidden="true">${px.join("")}</svg>`;
}

export const send = (msg) => chrome.runtime.sendMessage(msg);

export const faviconURL = (pageUrl, size = 32) => chrome.runtime.getURL(`/_favicon/?pageUrl=${encodeURIComponent(pageUrl)}&size=${size}`);

export const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
