// What an agent suggests in a drawing, and what the drawing becomes when he
// says yes. A suggestion is a list of parts: add something, change or remove
// an item of his. It lives in its own row and is drawn on top, so the drawing
// itself holds nothing he hasn't accepted. No browser needed in here.
import { generateNKeysBetween } from 'fractional-indexing';

const dice = () => Math.floor(Math.random() * 2 ** 31);
const live = e => e && !e.isDeleted;

/** Lines and pen strokes can run left of or above the point where they began. */
export function boxOf(e) {
  if (!e.points?.length) return { x: e.x, y: e.y, width: e.width, height: e.height };
  let [x1, y1, x2, y2] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of e.points) { x1 = Math.min(x1, x); y1 = Math.min(y1, y); x2 = Math.max(x2, x); y2 = Math.max(y2, y); }
  return { x: e.x + x1, y: e.y + y1, width: x2 - x1, height: y2 - y1 };
}
export function around(boxes) {
  const x = Math.min(...boxes.map(b => b.x)), y = Math.min(...boxes.map(b => b.y));
  return { x, y, width: Math.max(...boxes.map(b => b.x + b.width)) - x, height: Math.max(...boxes.map(b => b.y + b.height)) - y };
}

export const openParts = p => (p?.parts ?? []).filter(x => x.state === 'open');
const isArrow = p => !!p.anchors;

/** Saying yes to a box brings what it needs, and the arrows that then have both their ends. */
export function yesTo(parts, key) {
  const keys = new Set([key]), by = new Map(parts.map(p => [p.key, p]));
  for (const k of keys) for (const need of by.get(k)?.needs ?? []) if (by.get(need)?.state === 'open') keys.add(need);
  const there = k => keys.has(k) || by.get(k)?.state === 'accepted';
  for (const p of parts) if (p.state === 'open' && isArrow(p) && p.needs?.length && p.needs.some(k => keys.has(k)) && p.needs.every(there)) keys.add(p.key);
  return [...keys];
}
/** Saying no to a box takes its arrows along. The database does the same. */
export function noTo(parts, key) {
  const keys = new Set([key]);
  for (const k of keys) for (const p of parts) if (p.state === 'open' && p.needs?.includes(k)) keys.add(p.key);
  return [...keys];
}

/** One of his items as a part would leave it. The same few lines are in todo/src/sketch-shapes.ts. */
export function changedBy(e, part) {
  const { dx = 0, dy = 0, dw = 0, dh = 0, ...look } = part.set?.[e.id] ?? {};
  return { ...e, x: e.x + dx + (part.move?.dx ?? 0), y: e.y + dy + (part.move?.dy ?? 0), width: e.width + dw, height: e.height + dh, ...look };
}

function shiftEnd(arrow, end, dx, dy) {
  if (!dx && !dy) return arrow;
  const points = arrow.points.map(p => [...p]), last = points.length - 1;
  if (end === 'end') { points[last] = [points[last][0] + dx, points[last][1] + dy]; }
  else for (let i = 1; i <= last; i++) points[i] = [points[i][0] - dx, points[i][1] - dy];
  const moved = { ...arrow, points, ...(end === 'start' && { x: arrow.x + dx, y: arrow.y + dy }) };
  const { width, height } = boxOf(moved);
  return { ...moved, width, height };
}

/** A suggested arrow, with its ends where the things it points at are now. `at(id)` gives such a thing. */
function settled(part, at) {
  if (!isArrow(part)) return part.elements;
  let [arrow, ...words] = part.elements;
  let sumX = 0, sumY = 0;
  for (const end of ['start', 'end']) {
    const { id, box } = part.anchors[end], now = at(id);
    if (!live(now)) continue;
    const b = boxOf(now), dx = b.x - box.x, dy = b.y - box.y;
    arrow = shiftEnd(arrow, end, dx, dy);
    sumX += dx / 2; sumY += dy / 2;
  }
  return [arrow, ...words.map(w => ({ ...w, x: w.x + sumX, y: w.y + sumY }))];
}

/**
 * The elements that change when he accepts these parts, ready to be merged.
 * elements: the drawing as the database has it now, removed ones too.
 */
export function acceptInto(elements, parts, keys) {
  const was = new Map(elements.map(e => [e.id, e])), now = new Map();
  const at = id => now.get(id) ?? was.get(id);
  const put = e => now.set(e.id, { ...e, version: (was.get(e.id)?.version ?? 0) + 1, versionNonce: dice(), updated: Date.now() });
  const arrowsOn = ids => elements.map(e => at(e.id)).filter(e => live(e) && e.type === 'arrow' && !ids.includes(e.id) && [e.startBinding, e.endBinding].some(b => ids.includes(b?.elementId)));
  const chosen = parts.filter(p => keys.includes(p.key));

  for (const part of chosen.filter(p => p.op === 'change')) {
    for (const id of part.ids) if (live(at(id))) put(changedBy(at(id), part));
    if (!part.move) continue;
    for (const arrow of arrowsOn(part.ids)) {
      let next = arrow;
      const ends = ['start', 'end'].filter(end => part.ids.includes(arrow[`${end}Binding`]?.elementId));
      for (const end of ends) next = shiftEnd(next, end, part.move.dx, part.move.dy);
      put(next);
      for (const { id } of arrow.boundElements ?? []) if (live(at(id)) && !part.ids.includes(id)) put({ ...at(id), x: at(id).x + part.move.dx * ends.length / 2, y: at(id).y + part.move.dy * ends.length / 2 });
    }
  }
  for (const part of chosen.filter(p => p.op === 'remove')) {
    for (const id of part.ids) if (live(at(id))) put({ ...at(id), isDeleted: true });
    // An arrow he drew to it since then stays, and lets go.
    for (const a of arrowsOn(part.ids)) put({ ...a, startBinding: part.ids.includes(a.startBinding?.elementId) ? null : a.startBinding, endBinding: part.ids.includes(a.endBinding?.elementId) ? null : a.endBinding });
  }

  const adds = chosen.filter(p => p.op === 'add').sort((a, b) => isArrow(a) - isArrow(b)); // boxes first, so arrows find them
  const top = elements.reduce((t, e) => (e.index && e.index > t ? e.index : t), '') || null;
  const places = generateNKeysBetween(top, null, adds.reduce((n, p) => n + p.elements.length, 0));
  for (const part of adds) for (const e of settled(part, at)) {
    const next = { ...e, index: places.shift() };
    for (const end of ['startBinding', 'endBinding']) {
      const to = next[end] && at(next[end].elementId);
      if (!next[end]) continue;
      if (!live(to)) { next[end] = null; continue; }
      if (!to.boundElements?.some(b => b.id === e.id)) put({ ...to, boundElements: [...(to.boundElements ?? []), { type: 'arrow', id: e.id }] });
    }
    put(next);
  }
  return [...now.values()];
}

const VIOLET = '#6741d9';
const ghost = e => ({ ...e, id: `s-${e.id}`, containerId: e.containerId ? `s-${e.containerId}` : e.containerId, boundElements: e.boundElements?.map(b => ({ ...b, id: `s-${b.id}` })) ?? null, startBinding: null, endBinding: null,
  strokeColor: VIOLET, ...(e.type !== 'text' && e.type !== 'freedraw' && { strokeStyle: 'dashed' }), ...(['rectangle', 'ellipse', 'diamond'].includes(e.type) && { fillStyle: 'solid', backgroundColor: e.backgroundColor === 'transparent' || !e.backgroundColor ? '#f3f0ff' : e.backgroundColor }), isDeleted: false });

/** Then the old one has to be covered too, or it sticks out from under the new one. */
const touching = (a, b) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

/** What to draw on top: the open parts, violet and dashed, where they would end up. */
export function ghostsOf(elements, parts) {
  const open = parts.filter(p => p.state === 'open'), byId = new Map(elements.map(e => [e.id, e])), moved = new Map();
  for (const p of open) if (p.op === 'change') for (const id of p.ids) if (live(byId.get(id))) moved.set(id, changedBy(byId.get(id), p));
  const at = id => moved.get(id) ?? byId.get(id);
  return open.flatMap(p => {
    if (p.op === 'add') { const els = settled(p, at); return [{ part: p, draw: els.map(ghost), box: around(els.map(boxOf)), arrow: isArrow(p) ? els[0] : null }]; }
    const mine = p.ids.map(id => byId.get(id)).filter(live);
    if (!mine.length) return []; // he took it away himself
    if (p.op === 'remove') return [{ part: p, draw: [], cross: mine.filter(e => !(e.type === 'text' && e.containerId)).map(boxOf), box: around(mine.map(boxOf)) }];
    const now = mine.map(e => moved.get(e.id));
    const box = around(now.map(boxOf)), was = around(mine.map(boxOf));
    return [{ part: p, draw: now.map(ghost), box, cover: touching(was, box) ? around([was, box]) : box, from: p.move && was }];
  });
}

/** What the two buttons are about, in words. */
export function sayPart(parts, key) {
  const part = parts.find(p => p.key === key);
  if (!part) return '';
  const arrows = yesTo(parts, key).filter(k => k !== key && isArrow(parts.find(p => p.key === k))).length;
  const verb = part.op === 'add' ? 'Add ' : '';
  const text = `${verb}${part.label}${arrows ? ` and its ${arrows === 1 ? 'arrow' : `${arrows} arrows`}` : ''}`;
  return text[0].toUpperCase() + text.slice(1);
}
