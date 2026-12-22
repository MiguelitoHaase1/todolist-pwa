/**
 * The top bar stays on screen (hypothesis b2492250), 2026-12-14.
 *
 * Michael: "the top line that says Tasks and has the update button is hidden.
 * Also when I scroll down, always keep that shown at the top."
 *
 * The page used to scroll both ways while the header only stuck vertically, so
 * it slid off sideways. Now the bar sits outside the only area that scrolls.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const html = readFileSync(new URL("../index.html", import.meta.url), "utf-8");
const rule = (sel) => {
  const at = html.indexOf(`\n    ${sel} {`);
  assert.ok(at !== -1, `${sel} rule not found`);
  return html.slice(at, html.indexOf("}", at));
};

describe("top bar", () => {
  it("the page itself never scrolls, only the board does", () => {
    assert.match(rule("body"), /height: 100dvh/);
    assert.match(rule("body"), /overflow: hidden/);
    assert.match(rule("body"), /flex-direction: column/);
    assert.match(rule("#board"), /overflow: auto/);
    assert.match(rule("#board"), /min-height: 0/);
  });

  it("the bar clears the phone's notch", () => {
    assert.match(rule("#top-bar"), /safe-area-inset-top/);
    assert.match(rule("#top-bar"), /height: var\(--bar-height\)/);
  });

  it("refresh is in the bar, last, so it sits top right", () => {
    const bar = html.slice(html.indexOf('<header id="top-bar">'), html.indexOf("</header>"));
    assert.match(bar, /<h1>.*Tasks<\/span>/);
    const buttons = [...bar.matchAll(/<button[^>]*id="([^"]+)"/g)].map((m) => m[1]);
    assert.equal(buttons.at(-1), "refresh-btn");
    assert.doesNotMatch(html, /refresh-fixed/);
  });

  it("dragging a card near an edge scrolls the board, not the page", () => {
    assert.doesNotMatch(html, /window\.scrollBy/);
    assert.match(html, /getElementById\('board'\)\.scrollBy\(/);
  });

  it("a redraw keeps the board where he scrolled it", () => {
    const start = html.indexOf("function buildBoard()");
    const body = html.slice(start, html.indexOf("\n  }\n", start));
    assert.match(body, /scrollTo\(/);
  });
});
