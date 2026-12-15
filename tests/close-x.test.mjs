/**
 * An X in the top-right corner of an open card (9374c3e8), 2026-12-15.
 * Michael: "have an X in the top-right corner to close it down so I don't
 * have to go to the bottom and click Cancel or Save". It closes like Trello:
 * what he changed is kept, an untouched or empty new card just closes.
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
const sheet = () => {
  const at = html.indexOf('<div class="modal-overlay" id="edit-modal">');
  return html.slice(at, html.indexOf("<!-- Done note", at));
};

describe("the X on an open card", () => {
  it("sits in the card's header, next to the heading, before any field", () => {
    const s = sheet();
    const head = s.indexOf('class="modal-head"'), x = s.indexOf('id="edit-close"'), field = s.indexOf('class="field"');
    assert.ok(head > 0 && x > head && x < field, "X must be in the header, above the fields");
    assert.match(s, /id="edit-close"[^>]*aria-label="Close"/);
  });
  it("stays at the top while the card scrolls", () => {
    const rule = html.slice(html.indexOf(".modal-head {"), html.indexOf("}", html.indexOf(".modal-head {")));
    assert.match(rule, /position:\s*sticky/);
    assert.match(rule, /top:/);
  });
  it("keeps what he changed on a card that exists", () => {
    const { closeAction } = block("close x", "closeAction");
    assert.equal(closeAction({ creating: false, title: "Call Anna" }), "save");
  });
  it("adds a new card he gave a title, and just closes an empty one", () => {
    const { closeAction } = block("close x", "closeAction");
    assert.equal(closeAction({ creating: true, title: "Buy milk" }), "save");
    assert.equal(closeAction({ creating: true, title: "   " }), "close");
  });
  it("goes through Save, so a closed card saves exactly like the Save button", () => {
    const at = html.indexOf("getElementById('edit-close').addEventListener");
    assert.ok(at > 0, "X has no click handler");
    const handler = html.slice(at, at + 400);
    assert.match(handler, /closeAction\(/);
    assert.match(handler, /edit-save'\)\.click\(\)/);
    assert.match(handler, /closeSheet\(\)/);
  });
});
