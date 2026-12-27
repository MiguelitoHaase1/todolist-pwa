/** An agent's suggestion in a drawing, 2026-12-27: what accepting parts of it does to the drawing. */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { acceptInto, ghostsOf, noTo, sayPart, yesTo } from "../sketch/proposal.js";

const box = (id, x, y, more = {}) => ({ id, type: "rectangle", x, y, width: 100, height: 50, version: 4, versionNonce: 9, index: `a${id.charCodeAt(0) % 10}`, isDeleted: false, boundElements: null, strokeColor: "#1e1e1e", ...more });
const arrow = (id, from, to, x, y, dx, dy, more = {}) => ({ id, type: "arrow", x, y, width: Math.abs(dx), height: Math.abs(dy), points: [[0, 0], [dx, dy]], startBinding: { elementId: from }, endBinding: { elementId: to }, version: 1, versionNonce: 1, index: null, boundElements: null, isDeleted: false, ...more });
const his = [box("a", 0, 0), box("b", 300, 0), arrow("ab", "a", "b", 106, 25, 188, 0, { version: 2, index: "a5" })];
const parts = [
  { key: "new", op: "add", label: '"New"', state: "open", elements: [box("n", 0, 200, { version: 1, index: null })] },
  { key: "far", op: "add", label: '"Far"', state: "open", elements: [box("f", 300, 200, { version: 1, index: null })] },
  { key: "to-new", op: "add", label: "arrow", state: "open", needs: ["new"], elements: [arrow("an", "a", "n", 50, 56, 0, 138)], anchors: { start: { id: "a", box: his[0] }, end: { id: "n", box: { x: 0, y: 200 } } } },
  { key: "between", op: "add", label: "arrow", state: "open", needs: ["new", "far"], elements: [arrow("nf", "n", "f", 106, 225, 188, 0)], anchors: { start: { id: "n", box: { x: 0, y: 200 } }, end: { id: "f", box: { x: 300, y: 200 } } } },
  { key: "move", op: "change", label: 'move "B"', state: "open", ids: ["b"], move: { dx: 0, dy: 80 } },
  { key: "gone", op: "remove", label: 'remove "B"', state: "open", ids: ["b"] },
];
const take = (elements, keys, list = parts) => { const m = new Map(elements.map(e => [e.id, e])); for (const e of acceptInto(elements, list, keys)) m.set(e.id, e); return m; };

describe("which parts go together", () => {
  it("a box brings the arrows that then have both ends", () => {
    assert.deepEqual(yesTo(parts, "new").sort(), ["new", "to-new"]);
    assert.deepEqual(yesTo(parts, "between").sort(), ["between", "far", "new", "to-new"]);
    assert.equal(sayPart(parts, "new"), 'Add "New" and its arrow');
  });
  it("no box, no arrow", () => assert.deepEqual(noTo(parts, "new").sort(), ["between", "new", "to-new"]));
});

describe("accepting", () => {
  it("adds ordinary items on top, tied to what they point at", () => {
    const now = take(his, ["new", "to-new"]);
    assert.equal(now.size, 5);
    assert.ok(now.get("n").index > "a5" && now.get("an").index > now.get("n").index);
    assert.deepEqual(now.get("a").boundElements, [{ type: "arrow", id: "an" }]);
    assert.equal(now.get("a").version, 5); // his box changed too, so it wins over the older one
    assert.deepEqual(acceptInto(his, parts, ["new"]).map(e => e.id), ["n"]); // and nothing else is touched
  });
  it("an arrow finds a box he moved after the suggestion was made", () => {
    const now = take([box("a", 40, 10), ...his.slice(1)], ["new", "to-new"]).get("an");
    assert.deepEqual([now.x, now.y, now.x + now.points[1][0], now.y + now.points[1][1]], [90, 66, 50, 194]);
  });
  it("his arrow follows a box that moves", () => {
    const now = take(his, ["move"]);
    assert.equal(now.get("b").y, 80);
    assert.deepEqual(now.get("ab").points, [[0, 0], [188, 80]]);
  });
  it("an arrow to something he removed lets go", () => {
    const now = take(his, ["gone"]);
    assert.equal(now.get("b").isDeleted, true);
    assert.equal(now.get("ab").endBinding, null);
    assert.equal(now.get("ab").isDeleted, false);
  });
  it("comes back after going back: newer than the removed one", () => {
    const now = take([...his, box("n", 0, 200, { version: 7, isDeleted: true })], ["new"]).get("n");
    assert.deepEqual([now.version, now.isDeleted], [8, false]);
  });
  it("a change to something he took away himself does nothing", () => {
    assert.deepEqual(acceptInto([box("b", 0, 0, { isDeleted: true })], parts, ["move"]), []);
  });
});

describe("what is drawn on top", () => {
  it("a change covers all of the old one, a move away only its new place", () => {
    const word = { ...box("w", 0, 0), type: "text", text: "Infrastructure", width: 120 };
    const near = ghostsOf([word], [{ key: "s", op: "change", state: "open", ids: ["w"], move: { dx: 30, dy: 0 } }])[0], far = ghostsOf([word], [{ key: "s", op: "change", state: "open", ids: ["w"], move: { dx: 0, dy: 300 } }])[0];
    assert.deepEqual([near.cover.x, near.cover.width], [0, 150]);
    assert.deepEqual([far.cover.y, far.cover.height], [300, 50]);
  });
  it("only open parts, never his own elements, and the drawing is not touched", () => {
    const before = structuredClone(his);
    const g = ghostsOf(his, [{ ...parts[0], state: "accepted" }, { ...parts[1], state: "rejected" }, parts[4]]);
    assert.deepEqual(g.map(x => x.part.key), ["move"]);
    assert.ok(g[0].draw.every(e => e.id.startsWith("s-") && e.strokeColor === "#6741d9"));
    assert.deepEqual(his, before);
  });
});
