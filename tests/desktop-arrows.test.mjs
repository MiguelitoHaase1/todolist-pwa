/**
 * Left and right with a mouse, 2027-01-01.
 *
 * Michael: "when used on desktop, I don't know how to scroll right-left".
 * The only handle was a 4px scrollbar. Now each side has an arrow, and the arrow keys work.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const html = readFileSync(new URL("../index.html", import.meta.url), "utf-8");
const src = html.match(/\/\/ --- day stops ---([\s\S]*?)\/\/ --- end day stops ---/)?.[1] ?? "";
const nextStop = src && new Function(`${src}; return nextStop;`)();
const stops = [0, 316, 632, 948];

describe("one day per click", () => {
  it("goes to the next day and back", () => {
    assert.equal(nextStop(stops, 0, 1, 700), 316);
    assert.equal(nextStop(stops, 632, -1, 700), 316);
  });
  it("from halfway, it lines up with the nearest day that way", () => {
    assert.equal(nextStop(stops, 400, 1, 700), 632);
    assert.equal(nextStop(stops, 400, -1, 700), 316);
  });
  it("stops at both ends", () => {
    assert.equal(nextStop(stops, 632, 1, 700), 700);
    assert.equal(nextStop(stops, 700, 1, 700), 700);
    assert.equal(nextStop(stops, 0, -1, 700), 0);
  });
  it("a hair off a day counts as on it", () => {
    assert.equal(nextStop(stops, 315.5, 1, 700), 632);
    assert.equal(nextStop(stops, 316.5, -1, 700), 0);
  });
});

describe("the arrows on screen", () => {
  it("there is one on each side of the board, with a name", () => {
    assert.match(html, /<button[^>]*data-slide="-1"[^>]*aria-label="Earlier days"[\s\S]*<div id="board"><\/div>[\s\S]*<button[^>]*data-slide="1"[^>]*aria-label="Later days"/);
  });
  it("only with a mouse: a phone swipes", () => {
    assert.match(html, /\n    \.slide \{ display: none; \}/);
    const mouse = html.slice(html.indexOf("@media (hover: hover) and (pointer: fine) {"));
    assert.match(mouse, /^[\s\S]{0,400}\.slide \{[^}]*display: (grid|flex)/);
  });
  it("gone in the map and on the other pages", () => {
    assert.match(html, /#lane:has\(#board\[hidden\]\) \{ display: none; \}/);
    assert.match(html, /#lane:has\(#board\.is-map\) \.slide \{ display: none; \}/);
  });
});

describe("what the review found", () => {
  it("a mouse drag turns the day lock off, or a narrow window skips a day per tick", () => {
    assert.match(html, /addEventListener\('dragstart'[\s\S]{0,250}classList\.add\('card-in-hand'\)/);
    assert.match(html, /addEventListener\('dragend'[\s\S]{0,250}classList\.remove\('card-in-hand'\)/);
  });
  it("a redraw halfway a slide still ends on a day", () => {
    assert.match(html, /if \(slidingTo !== null\) landSlide\(slidingTo\)/);
  });
});
