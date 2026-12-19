/**
 * The iPhone widget's plus opens the board's New task sheet (1c35fbb3),
 * 2026-12-19. A widget can't type, so its plus is a link to /?add=1.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const html = readFileSync(new URL("../index.html", import.meta.url), "utf-8");
const block = (name, out) => {
  const start = html.indexOf(`// --- ${name} ---`), end = html.indexOf(`// --- end ${name} ---`);
  assert.ok(start > 0 && end > start, `${name} not found`);
  return new Function(`${html.slice(start, end)}; return { ${out} };`)();
};

describe("the add link", () => {
  it("reads add=1 from the address, and nothing else", () => {
    const { wantsAdd } = block("add link", "wantsAdd");
    assert.equal(wantsAdd("?add=1"), true);
    assert.equal(wantsAdd(""), false);
    assert.equal(wantsAdd("?add=0"), false);
    assert.equal(wantsAdd("?x=1"), false);
  });

  it("drops add=1 from the address, so a reload doesn't open the sheet again", () => {
    const { withoutAdd } = block("add link", "withoutAdd");
    assert.equal(withoutAdd("/?add=1"), "/");
    assert.equal(withoutAdd("/?add=1&x=2"), "/?x=2");
  });

  it("opens New task for today once the board has loaded", () => {
    const at = html.indexOf("wantsAdd(location.search)");
    assert.ok(at > 0, "nothing reads add=1 on load");
    const near = html.slice(at, at + 500);
    assert.match(near, /openCreateSheet\(localDateStr\(0\)\)/);
    assert.match(near, /history\.replaceState/);
  });
});
