/**
 * The light Time To Build look (hypothesis e7f3306e), 2026-12-14.
 *
 * Agreed with Michael: the paper green, the ink, the two typefaces and the
 * square corners. Not the big spacing, the 20px text or the margin line, because
 * he scans 30 cards on a phone. Red means P0 and nothing else.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const html = readFileSync(new URL("../index.html", import.meta.url), "utf-8");
const css = html.slice(html.indexOf("<style>"), html.indexOf("</style>"));

describe("Time To Build look", () => {
  it("uses the paper, sheet and ink of timetobuild.ai", () => {
    assert.match(css, /--bg: #EBF1E4/);
    assert.match(css, /--surface: #F6F5EF/);
    assert.match(css, /--text: #1B2840/);
  });
  it("has two typefaces and no others", () => {
    assert.doesNotMatch(html, /Inter'|Source Serif|Source\+Serif|JetBrains/);
    assert.match(html, /family=Newsreader/);
    assert.match(html, /family=IBM\+Plex\+Mono/);
  });
  it("has square corners and no shadows", () => {
    for (const [, v] of css.matchAll(/(?:border-radius|--radius-\w+): ([^;]+);/g)) assert.match(v, /^(0|var\(--radius-\w+\))$/);
    for (const [, v] of css.matchAll(/box-shadow: ([^;]+);/g)) assert.equal(v, "none");
  });
  it("nothing is left of the old coral", () => {
    assert.doesNotMatch(css, /coral|217, 119, 87|#D97757|--accent/);
  });
  it("red belongs to P0", () => {
    const red = css.split("\n").filter((l) => /var\(--p0\)/.test(l));
    assert.equal(red.length, 1, red.join("\n"));
  });
  it("text he types in is 16px, or the iPhone zooms in on it", () => {
    for (const sel of [".field input, .field select, .field textarea {", ".add-task-form .add-title {", ".act-reason input {"]) {
      const at = css.indexOf(`    ${sel}`);
      assert.ok(at > 0, sel);
      assert.match(css.slice(at, css.indexOf("}", at)), /font(-size)?:[^;]*16px/, sel);
    }
  });
});
