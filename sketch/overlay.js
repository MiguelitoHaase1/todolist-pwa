// A suggestion drawn on top of the drawing: same place, same zoom, but not in
// it. So it can't be saved, erased, undone or picked up by accident. Every part
// has a round button; tapping that, or the part itself, asks yes or no.
import { exportToSvg, getCommonBounds } from '@excalidraw/excalidraw';

const EDGE = 12; // room around a drawn part, for its line ends
const SIGN = { add: '+', change: '✎', remove: '−' };
const make = (tag, className, props = {}) => Object.assign(document.createElement(tag), { className, ...props });
const crossSvg = b => `<svg width="100%" height="100%" viewBox="0 0 ${b.width || 1} ${b.height || 1}" preserveAspectRatio="none"><path d="M0 0L${b.width || 1} ${b.height || 1}M${b.width || 1} 0L0 ${b.height || 1}" vector-effect="non-scaling-stroke"/></svg>`;

/**
 * room: Excalidraw's own container, so this lies above the canvas and below its buttons.
 * on: { pick(key | null), yes(key), no(key), say(key) → words, with(key) → all keys that go together }
 */
export function makeOverlay(room, api, on) {
  const layer = make('div', 'sk-layer'), marks = make('div', 'sk-marks'), pill = make('div', 'sk-pill', { hidden: true });
  room.append(layer, marks, pill);
  let shown = [], picked = null, view = { x: 0, y: 0, zoom: 1 }, round = 0, busy = false;
  const placed = []; // [node, box in the drawing]

  const at = (x, y) => [(x + view.x) * view.zoom, (y + view.y) * view.zoom];
  function lay() {
    for (const [node, b] of placed) {
      const [x, y] = at(b.x, b.y);
      node.style.transform = `translate(${x}px, ${y}px)`;
      node.style.width = `${b.width * view.zoom}px`;
      node.style.height = `${b.height * view.zoom}px`;
    }
    for (const g of shown) {
      const [x, y] = at(...g.spot);
      g.button.style.transform = `translate(${x - 22 + g.beside}px, ${y - 22 - g.beside}px)`;
      g.button.style.setProperty('--dot', Math.min(1, Math.max(0.55, view.zoom * 1.3))); // zoomed out it would cover the words; the place to tap stays 44px
    }
    const g = shown.find(s => s.part.key === picked);
    if (!g) return;
    const [x, y] = at(g.box.x + g.box.width / 2, g.box.y + g.box.height), [, top] = at(0, g.box.y);
    const w = pill.offsetWidth, h = pill.offsetHeight, W = room.clientWidth, H = room.clientHeight;
    const under = y + 14 + h < H - 80 ? y + 14 : Math.max(70, top - h - 26);
    pill.style.transform = `translate(${Math.max(8, Math.min(W - w - 8, x - w / 2))}px, ${Math.max(8, Math.min(H - h - 8, under))}px)`;
  }
  function look() {
    const s = api.getAppState();
    view = { x: s.scrollX, y: s.scrollY, zoom: s.zoom.value };
    lay();
  }

  function pick(key) {
    picked = shown.some(g => g.part.key === key) ? key : null;
    pill.hidden = !picked;
    const together = picked ? on.with(picked) : [];
    for (const g of shown) for (const n of [...g.nodes, g.button]) n.classList.toggle('is-picked', together.includes(g.part.key));
    layer.classList.toggle('has-pick', !!picked);
    if (picked) {
      const words = make('p', '', { textContent: on.say(picked) });
      const no = make('button', 'sk-no', { type: 'button', textContent: '✕ Reject', disabled: busy, onclick: () => on.no(picked) });
      const yes = make('button', 'sk-yes', { type: 'button', textContent: '✓ Accept', disabled: busy, onclick: () => on.yes(picked) });
      pill.replaceChildren(words, no, yes);
    }
    lay();
  }

  /** ghosts: from ghostsOf(). Drawn anew each time; a suggestion is small. */
  async function draw(ghosts) {
    const mine = ++round;
    const made = await Promise.all(ghosts.map(async g => {
      const nodes = [];
      const lay = (node, b) => { nodes.push([node, b]); return node; };
      const wide = (b, by) => ({ x: b.x - by, y: b.y - by, width: b.width + 2 * by, height: b.height + 2 * by });
      if (g.from) { // a dotted line from where it is to where it would go
        const a = [g.from.x + g.from.width / 2, g.from.y + g.from.height / 2], b = [g.box.x + g.box.width / 2, g.box.y + g.box.height / 2];
        const box = { x: Math.min(a[0], b[0]), y: Math.min(a[1], b[1]), width: Math.abs(a[0] - b[0]) || 1, height: Math.abs(a[1] - b[1]) || 1 };
        lay(make('div', 'sk-way', { innerHTML: `<svg width="100%" height="100%" viewBox="0 0 ${box.width} ${box.height}" preserveAspectRatio="none"><path d="M${a[0] - box.x} ${a[1] - box.y}L${b[0] - box.x} ${b[1] - box.y}" vector-effect="non-scaling-stroke"/></svg>` }), box);
      }
      if (g.part.op === 'change') lay(make('div', 'sk-over'), wide(g.cover, 6));
      for (const b of g.cross ?? []) lay(make('div', 'sk-cross', { innerHTML: crossSvg(b) }), wide(b, 4));
      if (g.draw.length) {
        const svg = await exportToSvg({ elements: g.draw, files: null, appState: { exportBackground: false, exportWithDarkMode: false }, exportPadding: EDGE, skipInliningFonts: true });
        const [x1, y1, x2, y2] = getCommonBounds(g.draw);
        svg.setAttribute('width', '100%'); svg.setAttribute('height', '100%');
        const holder = make('div', `sk-ghost is-${g.part.op}`);
        holder.append(svg);
        lay(holder, wide({ x: x1, y: y1, width: x2 - x1, height: y2 - y1 }, EDGE));
      }
      let spot = [g.box.x + g.box.width, g.box.y]; // the corner, and for an arrow on the line itself, near its start
      if (g.arrow) { const p = g.arrow.points, q = p[1]; spot = [g.arrow.x + q[0] * 0.24, g.arrow.y + q[1] * 0.24]; }
      const button = make('button', `sk-mark is-${g.part.op}${g.arrow ? ' is-arrow' : ''}`, { type: 'button', title: on.say(g.part.key), onclick: () => { on.pick(picked === g.part.key ? null : g.part.key); } });
      button.setAttribute('aria-label', on.say(g.part.key));
      button.append(make('span', '', { textContent: SIGN[g.part.op] }));
      const beside = g.draw.length && g.draw.every(e => e.type === 'text') ? 9 : 0; // loose words have no corner to sit on
      return { ...g, beside, placed: nodes, nodes: nodes.map(n => n[0]), button, spot };
    }));
    if (mine !== round) return;
    shown = made;
    placed.length = 0;
    placed.push(...made.flatMap(g => g.placed));
    layer.replaceChildren(...made.flatMap(g => g.nodes));
    marks.replaceChildren(...made.map(g => g.button));
    pick(picked);
    look();
  }

  // With the hand or the arrow, tapping the part itself works too. With the pen a tap is a dot.
  let down = null;
  const start = e => { down = e.target.tagName === 'CANVAS' && ['hand', 'selection'].includes(api.getAppState().activeTool.type) ? [e.clientX, e.clientY] : null; };
  const end = e => {
    if (!down || !shown.length || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 8) return;
    const r = room.getBoundingClientRect(), x = (e.clientX - r.left) / view.zoom - view.x, y = (e.clientY - r.top) / view.zoom - view.y, by = 8 / view.zoom;
    const hit = shown.filter(g => !g.arrow && x > g.box.x - by && x < g.box.x + g.box.width + by && y > g.box.y - by && y < g.box.y + g.box.height + by)
      .sort((a, b) => a.box.width * a.box.height - b.box.width * b.box.height)[0];
    on.pick(hit?.part.key ?? null);
  };
  room.addEventListener('pointerdown', start, true);
  room.addEventListener('pointerup', end, true);
  // Buttons on the drawing are not the drawing.
  for (const n of [marks, pill]) for (const type of ['pointerdown', 'pointerup', 'touchstart', 'touchend', 'wheel']) n.addEventListener(type, e => e.stopPropagation());
  const off = api.onScrollChange((x, y, zoom) => { view = { x, y, zoom: zoom.value }; lay(); });
  const size = new ResizeObserver(look);
  size.observe(room);

  return {
    draw, pick, look,
    busy(is) { busy = is; for (const b of pill.querySelectorAll('button')) b.disabled = is; },
    end() { round++; off(); size.disconnect(); room.removeEventListener('pointerdown', start, true); room.removeEventListener('pointerup', end, true); for (const n of [layer, marks, pill]) n.remove(); },
  };
}
