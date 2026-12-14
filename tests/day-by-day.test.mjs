/**
 * On the iPhone (hypothesis 6051b983), 2026-12-14.
 *
 * Michael: "it's a little bit blurry and sort of overloads the top", and "when I
 * scroll right and left, I like for it to lock a little bit more in on
 * individual days".
 *
 * iOS 26 blurs the top of a home-screen app unless a fixed, solid element at
 * least 90% as wide as the screen sits there (github.com/rexdotsh/ios-pwa-top-blur).
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const html = readFileSync(new URL("../index.html", import.meta.url), "utf-8");
const rule = (sel, from = 0) => {
  const at = html.indexOf(`${sel} {`, from);
  assert.ok(at !== -1, `${sel} rule not found`);
  return html.slice(at, html.indexOf("}", at));
};
const phone = html.indexOf("@media (max-width: 700px) {");

describe("no blur at the top", () => {
  it("the bar is fixed, solid and as wide as the screen", () => {
    const bar = rule("    #top-bar");
    assert.match(bar, /position: fixed; top: 0; left: 0; right: 0/);
    assert.match(bar, /background: var\(--bg\)/);
    assert.doesNotMatch(html, /backdrop-filter/);
    assert.match(rule("    body"), /padding-top: var\(--bar-height\)/);
  });
  it("the app doesn't draw under the status bar", () => {
    assert.match(html, /status-bar-style" content="default"/);
  });
});

describe("one day at a time on a phone", () => {
  it("a swipe stops at the next day", () => {
    assert.ok(phone > 0);
    assert.match(rule("#board", phone), /scroll-snap-type: x mandatory/);
    assert.match(rule(".column", phone), /scroll-snap-align: start/);
    assert.match(rule(".column", phone), /scroll-snap-stop: always/);
  });
  it("each day scrolls by itself, so a long day doesn't hide a short one", () => {
    assert.match(rule("#board", phone), /overflow-y: hidden/);
    assert.match(rule(".column", phone), /overflow-y: auto/);
  });
  it("a card being dragged can still cross the days", () => {
    assert.match(rule("#board.card-in-hand", phone), /scroll-snap-type: none/);
    assert.match(html, /classList\.add\('card-in-hand'\)/);
    assert.match(html, /classList\.remove\('card-in-hand'\)/);
  });
  it("a redraw keeps each day where he scrolled it", () => {
    const at = html.indexOf("function buildBoard()");
    assert.match(html.slice(at, html.indexOf("\n  }\n", at)), /dayScroll\[/);
  });
});
