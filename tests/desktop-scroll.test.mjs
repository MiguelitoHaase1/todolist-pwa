/**
 * Left and right with a mouse, 2027-01-01.
 *
 * Michael: "when used on desktop, I don't know how to scroll right-left".
 * The only handle was a 4px scrollbar. Arrows beside the board came and went the same
 * day: "Isn't it more normal to just have this scroll bar at the bottom". So a bar you
 * can see and grab, and the arrow keys.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const html = readFileSync(new URL("../index.html", import.meta.url), "utf-8");
const src = html.match(/\/\/ --- day stops ---([\s\S]*?)\/\/ --- end day stops ---/)?.[1] ?? "";
const nextStop = src && new Function(`${src}; return nextStop;`)();
const stops = [0, 316, 632, 948];

describe("one day per key press", () => {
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

describe("the scrollbar with a mouse", () => {
  const mouse = html.slice(html.indexOf("@media (hover: hover) and (pointer: fine) {")).slice(0, 700);
  it("is thick enough to grab, in a track you can see", () => {
    assert.match(mouse, /#board::-webkit-scrollbar \{ width: 14px; height: 14px; \}/);
    assert.match(mouse, /#board::-webkit-scrollbar-track \{ background: var\(--hover\)/);
    assert.match(mouse, /#board::-webkit-scrollbar-thumb:hover/);
  });
  it("there are no arrows beside the board", () => {
    assert.doesNotMatch(html, /data-slide|class="slide"|id="lane"/);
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
